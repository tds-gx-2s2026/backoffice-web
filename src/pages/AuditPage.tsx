import { useEffect, useState } from 'react';
import { AdminApiError, listAuditLogs, type AuditLogEntry, type AuditLogPage } from '../api/auditLogsClient';
import { GatewayConfigError } from '../api/authClient';
import { useAuth } from '../auth/useAuth';
import { AppShell } from '../components/AppShell';
import { LoadErrorBanner } from '../components/LoadErrorBanner';

const ACTION_LABELS = new Map<string, string>([
  ['BLOQUEO_USUARIO', 'Bloqueo de usuario'],
  ['DESBLOQUEO_USUARIO', 'Reactivación de usuario'],
  ['ALTA_ADMINISTRADOR', 'Alta de administrador'],
  ['NUEVA_CONTRASENA_TEMPORAL', 'Nueva contraseña temporal'],
  ['EXPORTACION_USUARIOS', 'Exportación de usuarios'],
]);

/** Un código que el Backoffice todavía no conoce se muestra tal cual, así no rompe la pantalla. */
function actionLabel(action: string): string {
  return ACTION_LABELS.get(action) ?? action;
}

/**
 * Identity guarda el motivo del bloqueo con las entidades HTML escapadas
 * (`HtmlUtils.htmlEscape`). React ya escapa al renderizar, así que se
 * decodifican para no mostrar `&amp;` literal; el resultado solo se usa como
 * texto, nunca como HTML.
 */
function decodeEntities(value: string): string {
  return new DOMParser().parseFromString(value, 'text/html').documentElement.textContent ?? value;
}

/**
 * Solo el motivo de un bloqueo llega escapado. El resto se muestra tal cual:
 * decodificarlo recortaría un `<` literal como si fuera un tag.
 */
function detailText(entry: AuditLogEntry): string {
  if (!entry.detail) {
    return '—';
  }
  return entry.action === 'BLOQUEO_USUARIO' ? decodeEntities(entry.detail) : entry.detail;
}

/** Una fecha que no se puede interpretar se muestra tal cual, en vez de "Invalid Date". */
function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'medium', hourCycle: 'h23' });
}

interface LoadError {
  message: string;
  /**
   * Si conviene ofrecer "Reintentar". No con 401 (la sesión terminó), 403 (falta
   * el rol) ni con el Gateway mal configurado: repetir el pedido no lo resuelve.
   */
  retryable: boolean;
}

function loadError(caught: unknown): LoadError {
  if (caught instanceof AdminApiError && caught.status === 401) {
    // authFetch ya intentó renovar: si sigue en 401 la sesión terminó y
    // ProtectedRoute lleva al login con el motivo.
    return { message: 'Tu sesión expiró. Volvé a iniciar sesión.', retryable: false };
  }
  if (caught instanceof AdminApiError && caught.status === 403) {
    return { message: 'No tenés permiso para ver el registro de auditoría.', retryable: false };
  }
  if (caught instanceof GatewayConfigError) {
    console.error('[backoffice] configuración de la entrada pública inválida:', caught);
    return {
      message:
        'El Backoffice está mal configurado y no puede contactar al Gateway. ' +
        'Avisale al equipo: reintentar no lo va a resolver.',
      retryable: false,
    };
  }
  return { message: 'No se pudo cargar el registro de auditoría. Intentá de nuevo.', retryable: true };
}

/**
 * Log de auditoría (#55): las acciones administrativas, de la más reciente a
 * la más antigua, en páginas de 20. Solo SUPERADMIN. Es de solo lectura: no
 * hay ninguna acción sobre los registros.
 */
export function AuditPage() {
  const { authFetch } = useAuth();
  // Un objeto nuevo por pedido: volver a pedir la misma página (reintento)
  // también dispara el efecto.
  const [request, setRequest] = useState({ page: 0 });
  const [result, setResult] = useState<AuditLogPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<LoadError | null>(null);

  useEffect(() => {
    let active = true;
    listAuditLogs(authFetch, request.page).then(
      (next) => {
        if (active) {
          setResult(next);
          setError(null);
          setLoading(false);
        }
      },
      (caught: unknown) => {
        if (active) {
          // Sin la página anterior: al lado del error se confundiría con la pedida.
          setResult(null);
          setError(loadError(caught));
          setLoading(false);
        }
      },
    );
    return () => {
      active = false;
    };
  }, [authFetch, request]);

  function goToPage(page: number) {
    setLoading(true);
    setError(null);
    setRequest({ page });
  }

  return (
    <AppShell>
      <header className="page-header">
        <h1>Auditoría</h1>
        <p className="page-lead">Acciones administrativas registradas, de la más reciente a la más antigua.</p>
      </header>

      <section className="card" aria-labelledby="audit-title">
        <h2 id="audit-title">Registro de acciones</h2>
        {error && (
          <LoadErrorBanner
            message={error.message}
            retryable={error.retryable}
            loading={loading}
            onRetry={() => goToPage(request.page)}
          />
        )}
        {result === null && !error && (
          <p className="state-loading muted" aria-busy="true">
            Cargando registro…
          </p>
        )}
        {result && result.totalElements === 0 && (
          <div className="empty-state">
            <p className="muted">Todavía no hay acciones registradas.</p>
          </div>
        )}
        {result && result.totalElements > 0 && (
          <>
            <div className="table-wrap">
              <table className="table">
                <caption className="visually-hidden">Acciones administrativas, de la más reciente a la más antigua</caption>
                <thead>
                  <tr>
                    <th scope="col">Fecha y hora</th>
                    <th scope="col">Administrador</th>
                    <th scope="col">Acción</th>
                    <th scope="col">Usuario afectado</th>
                    <th scope="col" className="cell-text">
                      Detalle
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {result.items.map((entry) => (
                    <tr key={entry.id}>
                      <td>
                        <time dateTime={entry.createdAt}>{formatDateTime(entry.createdAt)}</time>
                      </td>
                      <td className="mono">{entry.actorEmail}</td>
                      <td>{actionLabel(entry.action)}</td>
                      <td>
                        {entry.targetUserId ? (
                          <>
                            {entry.targetUsername && <span className="mono">{entry.targetUsername} </span>}
                            <span className="mono muted cell-id">{entry.targetUserId}</span>
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="cell-text">{detailText(entry)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <nav className="pager" aria-label="Paginación">
              <button
                type="button"
                className="button button-ghost"
                onClick={() => goToPage(result.page - 1)}
                disabled={loading || result.page === 0}
              >
                Anterior
              </button>
              <p className="muted">
                Página {result.page + 1} de {result.totalPages}
              </p>
              <button
                type="button"
                className="button button-ghost"
                onClick={() => goToPage(result.page + 1)}
                disabled={loading || result.page + 1 >= result.totalPages}
              >
                Siguiente
              </button>
            </nav>
          </>
        )}
      </section>
    </AppShell>
  );
}
