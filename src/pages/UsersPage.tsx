import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  getUserDetail,
  searchUsers,
  type AdminUserDetail,
  type AdminUserPage,
  type SearchUsersParams,
} from '../api/adminUsersClient';
import { useAuth } from '../auth/useAuth';
import { AppShell } from '../components/AppShell';
import { LoadErrorBanner } from '../components/LoadErrorBanner';
import { UserAccountPanel } from '../components/UserAccountPanel';
import { STATUS_LABELS, STATUS_TONES } from '../utils/accountStatus';
import { adminErrorMessage, isRetryableError } from '../utils/adminErrorMessage';
import { formatDateTime, formatShortDate } from '../utils/formatDate';

/** Mismo tope que valida Identity (largo máximo de un email). */
const MAX_QUERY_LENGTH = 320;

interface SearchState {
  params: SearchUsersParams;
  result: AdminUserPage | null;
  error: { message: string; retryable: boolean } | null;
}

/** El detalle abierto y un contador de cargas: cada carga reinicia el panel. */
interface Selection {
  account: AdminUserDetail;
  load: number;
}

/**
 * Buscador y detalle de usuarios (#53/#161). La búsqueda es parcial por email o
 * handle, o exacta por ID, y la hace Identity (#160); con el texto vacío lista
 * todas las cuentas. El detalle conserva las acciones de bloqueo de #54/#165.
 */
/**
 * `null`: Identity registra logins y esta cuenta no tuvo ninguno. `undefined`:
 * el campo no vino (un Identity anterior a #172), así que no se sabe.
 */
function LastLogin({ value }: { value: string | null | undefined }) {
  if (value === null) {
    return <span className="muted">Nunca</span>;
  }
  if (value === undefined) {
    return (
      <span className="muted" title="Sin dato">
        —
      </span>
    );
  }
  return <time dateTime={value}>{formatDateTime(value)}</time>;
}

export function UsersPage() {
  const { session, authFetch } = useAuth();
  const [query, setQuery] = useState('');
  // Lo que se pidió por última vez: la paginación y el reintento usan esto, no el input.
  const [params, setParams] = useState<SearchUsersParams>({ query: '', page: 0 });
  const [search, setSearch] = useState<SearchState | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [loadingDetailId, setLoadingDetailId] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  // Solo se aplica la respuesta del último detalle pedido: una más vieja que llega
  // tarde no puede pisarlo (y bloquear la cuenta equivocada) ni reabrir el panel.
  const latestDetailRequest = useRef(0);

  useEffect(() => {
    let active = true;
    searchUsers(authFetch, params).then(
      (page) => {
        if (active) setSearch({ params, result: page, error: null });
      },
      (caught: unknown) => {
        if (!active) return;
        setSearch((current) => ({
          params,
          // Si falló un cambio de página de la misma búsqueda, la tabla anterior queda visible.
          result: current?.params.query === params.query ? current.result : null,
          error: {
            message: adminErrorMessage(caught, 'No se encontraron cuentas.'),
            retryable: isRetryableError(caught),
          },
        }));
      },
    );
    return () => {
      active = false;
    };
  }, [authFetch, params]);

  // Guardia defensiva: la pantalla siempre está detrás de ProtectedRoute.
  if (!session) {
    return null;
  }

  const loading = search?.params !== params;
  const result = search?.result ?? null;

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    latestDetailRequest.current += 1;
    setSelection(null);
    setLoadingDetailId(null);
    setDetailError(null);
    setParams({ query: query.trim(), page: 0 });
  }

  function goToPage(page: number) {
    setDetailError(null);
    setParams((current) => ({ ...current, page }));
  }

  function retry() {
    // Un objeto nuevo con los mismos parámetros vuelve a disparar la búsqueda.
    setParams((current) => ({ ...current }));
  }

  // Se puede elegir otra cuenta mientras carga una: gana la última pedida.
  async function openDetail(userId: string) {
    const request = ++latestDetailRequest.current;
    setLoadingDetailId(userId);
    setDetailError(null);
    try {
      const account = await getUserDetail(authFetch, userId);
      if (request !== latestDetailRequest.current) return;
      setSelection({ account, load: request });
    } catch (caught) {
      if (request !== latestDetailRequest.current) return;
      setSelection(null);
      setDetailError(adminErrorMessage(caught, 'La cuenta ya no existe. Volvé a buscar.'));
    } finally {
      if (request === latestDetailRequest.current) setLoadingDetailId(null);
    }
  }

  function handleAccountChange(account: AdminUserDetail) {
    setSelection((current) => current && { ...current, account });
    // La fila de la tabla refleja el estado nuevo sin volver a buscar.
    setSearch((current) => {
      if (!current?.result) return current;
      const items = current.result.items.map((item) =>
        item.id === account.id ? { ...item, status: account.status } : item,
      );
      return { ...current, result: { ...current.result, items } };
    });
  }

  const page = result?.page ?? 0;
  const totalPages = result?.totalPages ?? 0;
  // La búsqueda tiene resultados, pero no en esta página (se borraron cuentas mientras se paginaba).
  const outOfRange = !!result && result.totalElements > 0 && result.items.length === 0;

  return (
    <AppShell>
      <header className="page-header">
        <h1>Usuarios</h1>
        <p className="page-lead">Buscá cuentas de udesa-x, revisá su actividad y bloqueá o reactivá con motivo.</p>
      </header>

      <section className="card" aria-labelledby="search-title">
        <h2 id="search-title">Buscar cuentas</h2>
        <form className="form-row" onSubmit={handleSearch}>
          <label className="field field-grow">
            Email, handle o ID
            <input
              type="search"
              value={query}
              maxLength={MAX_QUERY_LENGTH}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Todas las cuentas"
            />
          </label>
          <button type="submit" className="button button-primary" disabled={loading}>
            Buscar
          </button>
        </form>
        {/* Mientras se reintenta no queda el error de la vez anterior. */}
        {search?.error && !loading && (
          <LoadErrorBanner
            message={search.error.message}
            retryable={search.error.retryable}
            onRetry={retry}
          />
        )}
        {detailError && <p role="alert" className="notice notice-error">{detailError}</p>}

        {result === null && loading && (
          <p className="state-loading muted" aria-busy="true">
            Cargando cuentas…
          </p>
        )}

        {result && result.totalElements === 0 && (
          <div className="empty-state">
            <p className="muted">Ninguna cuenta coincide con la búsqueda.</p>
          </div>
        )}

        {outOfRange && (
          <div className="empty-state">
            <p className="muted">Esta página ya no tiene resultados. Volvé a la última.</p>
          </div>
        )}

        {result && result.items.length > 0 && (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Handle</th>
                  <th>Email</th>
                  <th>Estado</th>
                  <th>Registro</th>
                  <th>Última conexión</th>
                  <th>
                    <span className="visually-hidden">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {result.items.map((item) => (
                  <tr key={item.id}>
                    <td className="mono">{item.username}</td>
                    <td className="mono">{item.email}</td>
                    <td>
                      <span className={`status status-${STATUS_TONES[item.status]}`}>{STATUS_LABELS[item.status]}</span>
                    </td>
                    <td>{formatShortDate(item.createdAt)}</td>
                    {/* Fecha y hora (#58): sirve para detectar cuentas inactivas o abandonadas. */}
                    <td>
                      <LastLogin value={item.lastLoginAt} />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="button button-ghost button-small"
                        aria-label={`Ver detalle de ${item.username}`}
                        onClick={() => void openDetail(item.id)}
                        disabled={loadingDetailId === item.id}
                      >
                        {loadingDetailId === item.id ? 'Cargando…' : 'Ver detalle'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {result && result.totalElements > 0 && (
          <nav className="pager" aria-label="Paginación">
            <button
              type="button"
              className="button button-ghost"
              // Fuera de rango, la anterior también puede estar vacía: se salta a la última.
              onClick={() => goToPage(outOfRange ? Math.max(totalPages - 1, 0) : page - 1)}
              disabled={loading || page === 0}
            >
              Anterior
            </button>
            <p className="muted">
              {outOfRange
                ? `${result.totalElements} usuarios`
                : `Página ${page + 1} de ${totalPages} · ${result.totalElements} usuarios`}
            </p>
            <button
              type="button"
              className="button button-ghost"
              onClick={() => goToPage(page + 1)}
              disabled={loading || page + 1 >= totalPages}
            >
              Siguiente
            </button>
          </nav>
        )}
      </section>

      {selection && (
        <UserAccountPanel
          key={`${selection.account.id}-${selection.load}`}
          account={selection.account}
          onChange={handleAccountChange}
        />
      )}
    </AppShell>
  );
}
