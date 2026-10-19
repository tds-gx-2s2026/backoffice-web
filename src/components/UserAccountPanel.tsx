import { useState } from "react";
import { adminErrorMessage } from "../utils/adminErrorMessage";
import {
  reactivateUser,
  suspendUser,
  type AdminUserDetail,
} from "../api/adminUsersClient";
import { useAuth } from "../auth/useAuth";
import { STATUS_LABELS, STATUS_TONES } from "../utils/accountStatus";
import { decodeEntities } from "../utils/decodeEntities";
import { formatDate, formatShortDate } from "../utils/formatDate";

/** Mismo límite que `SuspendUserRequest` en identity-service. */
const MAX_REASON_LENGTH = 500;

type Pending = "suspend" | "reactivate" | null;

function formatCount(value: number | null): string {
  // null = el servicio que aporta el contador no respondió (udesa-x#53, D2).
  return value === null ? "No disponible" : value.toLocaleString("es-AR");
}

/**
 * Detalle de una cuenta (#53/#161) con las acciones de bloqueo de #54/#165.
 * Quién puede actuar sobre quién lo decide el backend (#162): acá no se replica
 * la matriz de permisos, solo se muestra el 403 que devuelve.
 */
export function UserAccountPanel({
  account,
  onChange,
}: {
  account: AdminUserDetail;
  onChange: (account: AdminUserDetail) => void;
}) {
  const { authFetch } = useAuth();
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState<Pending>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function confirm() {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      if (pending === "suspend") {
        const updated = await suspendUser(authFetch, account.id, reason.trim());
        // suspend devuelve la cuenta sin fecha de registro ni contadores: se conservan.
        onChange({ ...account, ...updated });
        setReason("");
        setNotice(`La cuenta de ${updated.username} quedó bloqueada.`);
      } else {
        const updated = await reactivateUser(authFetch, account.id);
        onChange({ ...account, ...updated });
        setNotice(`La cuenta de ${updated.username} quedó reactivada.`);
      }
      setPending(null);
    } catch (caught) {
      setError(adminErrorMessage(caught, "La cuenta ya no existe."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="card" aria-label="Detalle de la cuenta">
      <h2 className="mono">{account.username}</h2>
      <dl className="detail-list">
        <dt>Nombre</dt>
        <dd>
          {account.displayName ? decodeEntities(account.displayName) : "—"}
        </dd>
        <dt>Email</dt>
        <dd className="mono">{account.email}</dd>
        <dt>Rol</dt>
        <dd>{account.role}</dd>
        <dt>Estado</dt>
        <dd className={`status status-${STATUS_TONES[account.status]}`}>
          {STATUS_LABELS[account.status]}
        </dd>
        <dt>Fecha de registro</dt>
        <dd>{formatShortDate(account.createdAt)}</dd>
        <dt>Seguidores</dt>
        <dd>{formatCount(account.followersCount)}</dd>
        <dt>Posts</dt>
        <dd>{formatCount(account.postsCount)}</dd>
        {account.suspensionReason && (
          <>
            <dt>Motivo del último bloqueo</dt>
            <dd>{decodeEntities(account.suspensionReason)}</dd>
          </>
        )}
        {account.suspendedAt && (
          <>
            <dt>Fecha del último bloqueo</dt>
            <dd>{formatDate(account.suspendedAt)}</dd>
          </>
        )}
      </dl>

      {error && (
        <p role="alert" className="notice notice-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}

      {pending === null && account.status === "ACTIVE" && (
        <div className="form-stack">
          <label className="field">
            Motivo del bloqueo
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={MAX_REASON_LENGTH}
              disabled={loading}
              rows={3}
              required
            />
          </label>
          <p className="muted field-hint">
            {reason.length}/{MAX_REASON_LENGTH}
          </p>
          {/* CA.1 de #54: sin motivo no se puede ejecutar el bloqueo. */}
          <div className="form-actions">
            <button
              type="button"
              className="button button-danger"
              onClick={() => setPending("suspend")}
              disabled={loading || reason.trim() === ""}
            >
              Bloquear usuario
            </button>
          </div>
        </div>
      )}

      {pending === null && account.status === "SUSPENDED" && (
        <div className="form-actions">
          <button
            type="button"
            className="button button-primary"
            onClick={() => setPending("reactivate")}
            disabled={loading}
          >
            Reactivar cuenta
          </button>
        </div>
      )}

      {pending !== null && (
        <div
          role="group"
          aria-label="Confirmación"
          className={
            pending === "suspend"
              ? "confirm-box confirm-box-danger"
              : "confirm-box"
          }
        >
          <p>
            {pending === "suspend"
              ? `¿Bloquear a ${account.username}? Va a perder el acceso de inmediato y se cierran todas sus sesiones.`
              : `¿Reactivar a ${account.username}? Va a tener que volver a iniciar sesión.`}
          </p>
          <div className="form-actions">
            <button
              type="button"
              className={
                pending === "suspend"
                  ? "button button-danger"
                  : "button button-primary"
              }
              onClick={() => void confirm()}
              disabled={loading}
            >
              {pending === "suspend"
                ? "Confirmar bloqueo"
                : "Confirmar reactivación"}
            </button>
            <button
              type="button"
              className="button button-ghost"
              onClick={() => setPending(null)}
              disabled={loading}
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
