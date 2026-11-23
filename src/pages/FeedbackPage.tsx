import { useEffect, useRef, useState } from 'react';
import { AdminApiError } from '../api/adminUsersClient';
import { GatewayConfigError } from '../api/authClient';
import {
  listFeedback,
  markFeedbackRead,
  resolveFeedback,
  type FeedbackFilter,
  type FeedbackItem,
  type FeedbackPage as FeedbackPageData,
} from '../api/feedbackClient';
import { useAuth } from '../auth/useAuth';
import { AppShell } from '../components/AppShell';
import { FeedbackCard } from '../components/FeedbackCard';
import { adminErrorMessage } from '../utils/adminErrorMessage';

const NOT_FOUND_MESSAGE = 'El reporte ya no existe.';
const ALREADY_RESOLVED_MESSAGE = 'Otro administrador ya resolvió este reporte.';

const FILTERS: { value: FeedbackFilter; label: string }[] = [
  { value: 'OPEN', label: 'Bandeja' },
  { value: 'RESOLVED', label: 'Resueltos' },
  { value: 'ALL', label: 'Todos' },
];

const EMPTY_MESSAGES: Record<FeedbackFilter, string> = {
  OPEN: 'No hay reportes pendientes en la bandeja.',
  RESOLVED: 'Todavía no hay reportes resueltos.',
  ALL: 'Todavía nadie envió feedback.',
};

interface LoadError {
  message: string;
  /** Sin "Reintentar" con 401, 403 o el Gateway mal configurado: repetir no lo resuelve. */
  retryable: boolean;
}

function loadError(caught: unknown): LoadError {
  const retryable =
    !(caught instanceof GatewayConfigError) &&
    !(caught instanceof AdminApiError && (caught.status === 401 || caught.status === 403));
  return { message: adminErrorMessage(caught, NOT_FOUND_MESSAGE), retryable };
}

function actionError(caught: unknown): string {
  if (caught instanceof AdminApiError && caught.status === 409) {
    return ALREADY_RESOLVED_MESSAGE;
  }
  return adminErrorMessage(caught, NOT_FOUND_MESSAGE);
}

/**
 * Bandeja de feedback y reportes de error de la app (#61, sobre lo que guarda
 * #16 en Identity). La principal muestra nuevos y leídos; resolver un reporte
 * lo saca de ahí, pero sigue en "Resueltos" y "Todos" (se conserva aunque el
 * autor se bloquee o se elimine). Identity ya devuelve el handle y el estado
 * del autor, así que no hace falta hidratarlo.
 */
export function FeedbackPage() {
  const { session, authFetch } = useAuth();
  // Invalidates mutation closures synchronously, including rapid navigation.
  const viewVersion = useRef(0);
  const [filter, setFilter] = useState<FeedbackFilter>('OPEN');
  const [page, setPage] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const [result, setResult] = useState<FeedbackPageData | null>(null);
  // Clave de la última carga terminada: mientras no coincida con la actual, se está cargando.
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listError, setListError] = useState<LoadError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const currentKey = `${filter}:${page}:${reloadKey}`;
  const loading = loadedKey !== currentKey;

  useEffect(() => {
    let active = true;
    const key = `${filter}:${page}:${reloadKey}`;
    listFeedback(authFetch, filter, page)
      .then((loaded) => {
        if (!active) return;
        setListError(null);
        // Si resolver vació la última página, se vuelve a la anterior.
        if (loaded.items.length === 0 && page > 0) {
          setPage(page - 1);
          return;
        }
        setResult(loaded);
      })
      .catch((caught: unknown) => {
        if (active) setListError(loadError(caught));
      })
      .finally(() => {
        if (active) setLoadedKey(key);
      });
    return () => {
      active = false;
    };
  }, [authFetch, filter, page, reloadKey]);

  // Guardia defensiva: la pantalla siempre está detrás de ProtectedRoute.
  if (!session) {
    return null;
  }

  function reload() {
    viewVersion.current += 1;
    setListError(null);
    setReloadKey((key) => key + 1);
  }

  function changeFilter(next: FeedbackFilter) {
    if (next === filter) return;
    viewVersion.current += 1;
    setFilter(next);
    setPage(0);
    setResult(null);
    setError(null);
    setNotice(null);
    setListError(null);
  }

  function changePage(next: number) {
    viewVersion.current += 1;
    setPage(next);
  }

  /** Reemplaza el reporte en la página o, si ya no corresponde al filtro, lo saca. */
  function applyUpdate(updated: FeedbackItem) {
    const leaves = filter === 'OPEN' && updated.status === 'RESOLVED';
    setResult(
      (current) =>
        current && {
          ...current,
          items: leaves
            ? current.items.filter((item) => item.id !== updated.id)
            : current.items.map((item) => (item.id === updated.id ? updated : item)),
        },
    );
    return leaves;
  }

  async function run(action: () => Promise<FeedbackItem>, done: string) {
    const startedInView = viewVersion.current;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await action();
      setNotice(done);
      // Al salir un reporte de la bandeja se recarga para completar la página.
      // If navigation happened while awaiting the mutation, this closure's
      // filter/page no longer describes result. Reload the current selection
      // instead, invalidating any list request started before the mutation.
      if (startedInView !== viewVersion.current || applyUpdate(updated)) reload();
    } catch (caught) {
      setError(actionError(caught));
      // Otro administrador lo cambió o ya no existe: se muestra el estado real.
      if (caught instanceof AdminApiError && (caught.status === 404 || caught.status === 409)) reload();
    } finally {
      setBusy(false);
    }
  }

  function handleMarkRead(item: FeedbackItem) {
    void run(() => markFeedbackRead(authFetch, item.id), 'Reporte marcado como leído.');
  }

  function handleResolve(item: FeedbackItem) {
    const done =
      filter === 'OPEN' ? 'Reporte resuelto: salió de la bandeja principal.' : 'Reporte marcado como resuelto.';
    void run(() => resolveFeedback(authFetch, item.id), done);
  }

  const disabled = busy || loading;

  return (
    <AppShell>
      <header className="page-header">
        <h1>Feedback y errores</h1>
        <p className="page-lead">
          Feedback y reportes de errores enviados desde la app, del más nuevo al más viejo.
        </p>
      </header>

      <div className="filter-tabs" role="group" aria-label="Filtrar por estado">
        {FILTERS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            className={`button button-small ${value === filter ? 'button-primary' : 'button-ghost'}`}
            aria-pressed={value === filter}
            onClick={() => changeFilter(value)}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <p role="alert" className="notice notice-error">{error}</p>}
      {notice && <p role="status" className="notice">{notice}</p>}
      {listError && (
        <p role="alert" className="notice notice-error">
          {listError.message}
        </p>
      )}
      {listError?.retryable && (
        <div className="form-actions">
          <button type="button" className="button button-ghost" onClick={reload} disabled={loading}>
            Reintentar
          </button>
        </div>
      )}

      {result === null && loading && <p className="muted">Cargando reportes…</p>}

      {result !== null && result.items.length === 0 && (
        <section className="card card-empty">
          <p className="muted">{EMPTY_MESSAGES[filter]}</p>
        </section>
      )}

      {result?.items.map((item) => (
        <FeedbackCard
          key={item.id}
          item={item}
          busy={disabled}
          onMarkRead={handleMarkRead}
          onResolve={handleResolve}
        />
      ))}

      {result !== null && (
        <nav className="form-actions pagination" aria-label="Paginación">
          <button
            type="button"
            className="button button-ghost"
            onClick={() => changePage(page - 1)}
            disabled={loading || page === 0}
          >
            Anterior
          </button>
          <span className="muted">Página {page + 1}</span>
          <button
            type="button"
            className="button button-ghost"
            onClick={() => changePage(page + 1)}
            disabled={loading || page + 1 >= result.totalPages}
          >
            Siguiente
          </button>
        </nav>
      )}
    </AppShell>
  );
}
