import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AdminApiError,
  lookupUser,
  reactivateUser,
  suspendUser,
  type AdminUser,
} from '../api/adminUsersClient';
import { GatewayConfigError } from '../api/authClient';
import { useAuth } from '../auth/useAuth';

/** Mismo límite que `SuspendUserRequest` en identity-service. */
const MAX_REASON_LENGTH = 500;

const STATUS_LABELS: Record<AdminUser['status'], string> = {
  ACTIVE: 'Activa',
  SUSPENDED: 'Bloqueada',
  DELETED: 'Eliminada',
};

type Pending = 'suspend' | 'reactivate' | null;

/**
 * Identity guarda los textos libres con las entidades HTML escapadas
 * (`HtmlUtils.htmlEscape`). React ya escapa al renderizar, así que se
 * decodifican para no mostrar `&amp;` literal; el resultado solo se usa como
 * texto, nunca como HTML.
 */
function decodeEntities(value: string): string {
  return new DOMParser().parseFromString(value, 'text/html').documentElement.textContent ?? value;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short', hour12: false });
}

/**
 * Bloqueo administrativo de cuentas (#54 / #165). Quién puede actuar sobre
 * quién lo decide el backend (#162): acá no se replica la matriz de permisos,
 * solo se muestra el 403 que devuelve.
 */
export function UserSuspensionPage() {
  const { session, logout } = useAuth();
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState<AdminUser | null>(null);
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState<Pending>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Guardia defensiva: la pantalla siempre está detrás de ProtectedRoute.
  if (!session) {
    return null;
  }
  const accessToken = session.accessToken;

  function handleError(caught: unknown) {
    if (caught instanceof AdminApiError) {
      if (caught.status === 401) {
        // Token vencido o sesión revocada: el backoffice no refresca tokens,
        // así que se cierra la sesión y ProtectedRoute lleva al login.
        void logout();
        return;
      }
      if (caught.status === 403) {
        setError(`No tenés permiso para esta acción. ${caught.message}`);
      } else if (caught.status === 404) {
        setError('No se encontró ninguna cuenta con ese ID, email o handle.');
      } else {
        setError(caught.message);
      }
    } else if (caught instanceof GatewayConfigError) {
      console.error('[backoffice] configuración de la entrada pública inválida:', caught);
      setError(
        'El Backoffice está mal configurado y no puede contactar al Gateway. ' +
          'Avisale al equipo: reintentar no lo va a resolver.',
      );
    } else {
      setError('No se pudo conectar con el servidor. Intentá de nuevo.');
    }
  }

  async function run(action: () => Promise<void>) {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      await action();
    } catch (caught) {
      handleError(caught);
    } finally {
      setLoading(false);
    }
  }

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTarget(null);
    setPending(null);
    setReason('');
    void run(async () => {
      setTarget(await lookupUser(accessToken, query.trim()));
    });
  }

  function confirm(user: AdminUser) {
    void run(async () => {
      if (pending === 'suspend') {
        const updated = await suspendUser(accessToken, user.id, reason.trim());
        setTarget(updated);
        setReason('');
        setNotice(`La cuenta de ${updated.username} quedó bloqueada.`);
      } else {
        const updated = await reactivateUser(accessToken, user.id);
        setTarget(updated);
        setNotice(`La cuenta de ${updated.username} quedó reactivada.`);
      }
      setPending(null);
    });
  }

  return (
    <main>
      <header>
        <h1>Bloqueo de usuarios</h1>
        <Link to="/">Volver al inicio</Link>
      </header>

      <form onSubmit={handleSearch}>
        <label>
          ID, email o handle
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            disabled={loading}
            placeholder="@usuario"
            required
          />
        </label>
        <button type="submit" disabled={loading || query.trim() === ''}>
          Buscar
        </button>
      </form>

      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}

      {target && (
        <section aria-label="Cuenta encontrada">
          <h2>{target.username}</h2>
          <dl>
            <dt>Nombre</dt>
            <dd>{target.displayName ? decodeEntities(target.displayName) : '—'}</dd>
            <dt>Email</dt>
            <dd>{target.email}</dd>
            <dt>Rol</dt>
            <dd>{target.role}</dd>
            <dt>Estado</dt>
            <dd>{STATUS_LABELS[target.status]}</dd>
            {target.suspensionReason && (
              <>
                <dt>Motivo del último bloqueo</dt>
                <dd>{decodeEntities(target.suspensionReason)}</dd>
              </>
            )}
            {target.suspendedAt && (
              <>
                <dt>Fecha del último bloqueo</dt>
                <dd>{formatDate(target.suspendedAt)}</dd>
              </>
            )}
          </dl>

          {pending === null && target.status === 'ACTIVE' && (
            <div>
              <label>
                Motivo del bloqueo
                <textarea
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  maxLength={MAX_REASON_LENGTH}
                  disabled={loading}
                  required
                />
              </label>
              <p>
                {reason.length}/{MAX_REASON_LENGTH}
              </p>
              {/* CA.1: sin motivo no se puede ejecutar el bloqueo. */}
              <button
                type="button"
                onClick={() => setPending('suspend')}
                disabled={loading || reason.trim() === ''}
              >
                Bloquear usuario
              </button>
            </div>
          )}

          {pending === null && target.status === 'SUSPENDED' && (
            <button type="button" onClick={() => setPending('reactivate')} disabled={loading}>
              Reactivar cuenta
            </button>
          )}

          {pending !== null && (
            <div role="group" aria-label="Confirmación">
              <p>
                {pending === 'suspend'
                  ? `¿Bloquear a ${target.username}? Va a perder el acceso de inmediato y se cierran todas sus sesiones.`
                  : `¿Reactivar a ${target.username}? Va a tener que volver a iniciar sesión.`}
              </p>
              <button type="button" onClick={() => confirm(target)} disabled={loading}>
                {pending === 'suspend' ? 'Confirmar bloqueo' : 'Confirmar reactivación'}
              </button>
              <button type="button" onClick={() => setPending(null)} disabled={loading}>
                Cancelar
              </button>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
