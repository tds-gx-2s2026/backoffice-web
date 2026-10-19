import { useCallback, useEffect, useRef, useState } from 'react';
import { lookupUser, suspendUser, type AdminUser } from '../api/adminUsersClient';
import {
  dismissReport,
  listReportCases,
  resolveReportCase,
  type CaseReport,
  type ReportCase,
  type ReportCasePage,
} from '../api/reportsClient';
import { GatewayConfigError } from '../api/authClient';
import { AdminApiError } from '../api/adminUsersClient';
import { useAuth } from '../auth/useAuth';
import { AppShell } from '../components/AppShell';
import { ReportCaseCard } from '../components/ReportCaseCard';
import { adminErrorMessage } from '../utils/adminErrorMessage';

const NOT_FOUND_MESSAGE = 'La denuncia o la cuenta ya no existe. Puede que otro administrador ya la haya atendido.';

interface LoadError {
  message: string;
  /**
   * Si conviene ofrecer "Reintentar". No con 401 (la sesión terminó), 403 (falta
   * el rol) ni con el Gateway mal configurado: repetir el pedido no lo resuelve.
   */
  retryable: boolean;
}

function loadError(caught: unknown): LoadError {
  const retryable =
    !(caught instanceof GatewayConfigError) &&
    !(caught instanceof AdminApiError && (caught.status === 401 || caught.status === 403));
  return { message: adminErrorMessage(caught, NOT_FOUND_MESSAGE), retryable };
}

/** Saca de la página el caso de una cuenta (resuelto o suspendido). */
function withoutCase(current: ReportCasePage | null, reportedId: string): ReportCasePage | null {
  return current && { ...current, items: current.items.filter((item) => item.reportedId !== reportedId) };
}

/**
 * Saca una denuncia descartada de su caso y recalcula los totales con las que
 * quedan (el caso trae todas sus pendientes). Sin pendientes, el caso sale.
 */
function withoutReport(current: ReportCasePage | null, reportId: string): ReportCasePage | null {
  if (!current) {
    return current;
  }
  const items = current.items.flatMap((item) => {
    if (!item.reports.some((report) => report.id === reportId)) {
      return [item];
    }
    const reports = item.reports.filter((report) => report.id !== reportId);
    if (reports.length === 0) {
      return [];
    }
    const reasons: ReportCase['reasons'] = {};
    reports.forEach((report) => {
      reasons[report.reason] = (reasons[report.reason] ?? 0) + 1;
    });
    const lastReportedAt = reports.reduce((latest, report) =>
      Date.parse(report.createdAt) > Date.parse(latest.createdAt) ? report : latest,
    ).createdAt;
    return [
      {
        ...item,
        reports,
        reasons,
        lastReportedAt,
        reportCount: reports.length,
        reporterCount: new Set(reports.map((report) => report.reporterId)).size,
      },
    ];
  });
  return { ...current, items };
}

/**
 * Gestión de denuncias (#166): casos de social-service ordenados por severidad,
 * con los usuarios hidratados desde Identity (D7). Descartar y resolver los
 * valida social; suspender, Identity. La pantalla solo oculta lo que ya sabe
 * que el backend va a rechazar.
 */
export function ReportsPage() {
  const { session, authFetch } = useAuth();
  const [page, setPage] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const [result, setResult] = useState<ReportCasePage | null>(null);
  // Clave de la última carga terminada: mientras no coincida con la actual, se
  // está cargando (derivado, para no hacer setState sincrónico en el effect).
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [users, setUsers] = useState<ReadonlyMap<string, AdminUser | null>>(new Map());
  const requested = useRef(new Set<string>());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // El error de la última carga va aparte del de una acción: solo ese ofrece "Reintentar".
  const [listError, setListError] = useState<LoadError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  /** Lookup de las cuentas que todavía no se pidieron; un fallo queda como `null`. */
  const hydrate = useCallback(
    async (ids: string[]) => {
      const missing = [...new Set(ids)].filter((id) => !requested.current.has(id));
      if (missing.length === 0) {
        return;
      }
      missing.forEach((id) => requested.current.add(id));
      const settled = await Promise.allSettled(missing.map((id) => lookupUser(authFetch, id)));
      setUsers((previous) => {
        const next = new Map(previous);
        settled.forEach((outcome, index) => {
          next.set(missing[index], outcome.status === 'fulfilled' ? outcome.value : null);
        });
        return next;
      });
    },
    [authFetch],
  );

  const currentKey = `${page}:${reloadKey}`;
  const loading = loadedKey !== currentKey;

  useEffect(() => {
    let active = true;
    const key = `${page}:${reloadKey}`;
    listReportCases(authFetch, page)
      .then((loaded) => {
        if (!active) return;
        setListError(null);
        // Si una acción vació la última página, se vuelve a la anterior.
        if (loaded.items.length === 0 && page > 0) {
          setPage(page - 1);
          return;
        }
        setResult(loaded);
        void hydrate(loaded.items.map((item) => item.reportedId));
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
  }, [authFetch, hydrate, page, reloadKey]);

  // Guardia defensiva: la pantalla siempre está detrás de ProtectedRoute.
  if (!session) {
    return null;
  }

  function reload() {
    setListError(null);
    setReloadKey((key) => key + 1);
  }

  /**
   * Corre una acción; si sale bien avisa, saca de la lista lo que cerró y
   * recarga la página actual. Si la recarga falla, lo cerrado ya no está en
   * pantalla para volver a tocarlo.
   */
  async function run(
    action: () => Promise<string>,
    closed: (current: ReportCasePage | null) => ReportCasePage | null,
  ): Promise<boolean> {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      setNotice(await action());
      setResult(closed);
      reload();
      return true;
    } catch (caught) {
      setError(adminErrorMessage(caught, NOT_FOUND_MESSAGE));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function handleDismiss(report: CaseReport) {
    return run(
      async () => {
        await dismissReport(authFetch, report.id);
        return 'Denuncia descartada.';
      },
      (current) => withoutReport(current, report.id),
    );
  }

  function handleResolve(reportCase: ReportCase, name: string) {
    return run(
      async () => {
        await resolveReportCase(authFetch, reportCase.reportedId);
        return `El caso de ${name} quedó resuelto.`;
      },
      (current) => withoutCase(current, reportCase.reportedId),
    );
  }

  function handleSuspend(reportCase: ReportCase, account: AdminUser, reason: string) {
    return run(
      async () => {
        // D5: primero Identity; si la suspensión falla, el caso queda abierto.
        // Si ya está suspendida (un intento anterior suspendió y falló al
        // resolver), el reintento solo resuelve.
        let updated = account;
        if (account.status !== 'SUSPENDED') {
          updated = await suspendUser(authFetch, account.id, reason);
          setUsers((previous) => new Map(previous).set(updated.id, updated));
        }
        await resolveReportCase(authFetch, reportCase.reportedId);
        return `La cuenta de ${updated.username} quedó suspendida y el caso, resuelto.`;
      },
      (current) => withoutCase(current, reportCase.reportedId),
    );
  }

  const disabled = busy || loading;

  return (
    <AppShell>
      <header className="page-header">
        <h1>Denuncias</h1>
        <p className="page-lead">Cuentas denunciadas con denuncias pendientes, de más a menos denunciantes.</p>
      </header>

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

      {result === null && loading && <p className="muted">Cargando denuncias…</p>}

      {result !== null && result.items.length === 0 && (
        <section className="card card-empty">
          <p className="muted">No hay denuncias pendientes.</p>
        </section>
      )}

      {result?.items.map((reportCase) => (
        <ReportCaseCard
          key={reportCase.reportedId}
          reportCase={reportCase}
          account={users.get(reportCase.reportedId)}
          reporters={users}
          actorRole={session.claims.role}
          isOwnCase={reportCase.reportedId === session.claims.sub}
          busy={disabled}
          onExpand={(expanded) => void hydrate(expanded.reports.map((report) => report.reporterId))}
          onDismiss={handleDismiss}
          onResolve={handleResolve}
          onSuspend={handleSuspend}
        />
      ))}

      {result !== null && (
        <nav className="form-actions pagination" aria-label="Paginación">
          <button
            type="button"
            className="button button-ghost"
            onClick={() => setPage(page - 1)}
            disabled={loading || page === 0}
          >
            Anterior
          </button>
          <span className="muted">Página {page + 1}</span>
          <button
            type="button"
            className="button button-ghost"
            onClick={() => setPage(page + 1)}
            disabled={loading || !result.hasNext}
          >
            Siguiente
          </button>
        </nav>
      )}
    </AppShell>
  );
}
