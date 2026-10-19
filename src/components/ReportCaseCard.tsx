import { useState } from 'react';
import type { AdminUser } from '../api/adminUsersClient';
import { REASON_LABELS, type CaseReport, type ReportCase, type ReportReason } from '../api/reportsClient';
import type { AdminRole } from '../auth/jwt';
import { STATUS_LABELS, STATUS_TONES } from '../utils/accountStatus';
import { canSuspend } from '../utils/canSuspend';
import { decodeEntities } from '../utils/decodeEntities';
import { formatDate } from '../utils/formatDate';

/** Mismo límite que `SuspendUserRequest` en identity-service. */
const MAX_REASON_LENGTH = 500;

type Pending = 'resolve' | 'suspend' | null;

/** `Spam (3), Acoso (2)`: de más a menos denuncias. */
function formatReasons(reasons: ReportCase['reasons']): string {
  return (Object.entries(reasons) as [ReportReason, number][])
    .sort(([, a], [, b]) => b - a)
    .map(([reason, count]) => `${REASON_LABELS[reason]} (${count})`)
    .join(', ');
}

interface ReportCaseCardProps {
  reportCase: ReportCase;
  /** `undefined` mientras se hidrata; `null` si el lookup falló. */
  account: AdminUser | null | undefined;
  /** Denunciantes ya hidratados (mismo criterio que `account`). */
  reporters: ReadonlyMap<string, AdminUser | null>;
  actorRole: AdminRole;
  /** D10: nadie actúa sobre las denuncias contra sí mismo. */
  isOwnCase: boolean;
  /** Hay una acción en curso en la página: todas las acciones se deshabilitan. */
  busy: boolean;
  onExpand: (reportCase: ReportCase) => void;
  onDismiss: (report: CaseReport) => Promise<boolean>;
  onResolve: (reportCase: ReportCase, name: string) => Promise<boolean>;
  onSuspend: (reportCase: ReportCase, account: AdminUser, reason: string) => Promise<boolean>;
}

/** Un caso de denuncias (#166): datos del denunciado, sus denuncias y las acciones. */
export function ReportCaseCard({
  reportCase,
  account,
  reporters,
  actorRole,
  isOwnCase,
  busy,
  onExpand,
  onDismiss,
  onResolve,
  onSuspend,
}: ReportCaseCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [pending, setPending] = useState<Pending>(null);
  const [reason, setReason] = useState('');

  const name = account?.username ?? reportCase.reportedId;
  const reporterLabel = reportCase.reporterCount === 1 ? 'denunciante' : 'denunciantes';
  const showSuspend = account != null && account.status !== 'SUSPENDED' && canSuspend(actorRole, account.role);

  function toggle() {
    if (!expanded) {
      onExpand(reportCase);
    }
    setExpanded(!expanded);
  }

  function startSuspend() {
    setReason(`Denuncias: ${formatReasons(reportCase.reasons)}`.slice(0, MAX_REASON_LENGTH));
    setPending('suspend');
  }

  async function confirm() {
    let done: boolean;
    if (pending === 'suspend') {
      // Sin la cuenta no hay a quién suspender; nunca se cae a resolver sin suspender.
      if (!account) return;
      done = await onSuspend(reportCase, account, reason.trim());
    } else {
      done = await onResolve(reportCase, name);
    }
    if (done) {
      setPending(null);
    }
  }

  return (
    <section className="card" aria-label={`Caso de ${name}`}>
      <div className="case-header">
        <h2 className="mono">{name}</h2>
        {account && (
          <span className={`status status-${STATUS_TONES[account.status]}`}>{STATUS_LABELS[account.status]}</span>
        )}
      </div>
      {account === null && <p className="muted">Cuenta no disponible</p>}
      {account?.displayName && <p>{decodeEntities(account.displayName)}</p>}

      <ul className="case-meta">
        <li>
          {reportCase.reporterCount} {reporterLabel}
        </li>
        <li>{formatReasons(reportCase.reasons)}</li>
        <li>Última denuncia: {formatDate(reportCase.lastReportedAt)}</li>
      </ul>

      {pending === null && (
        <div className="form-actions">
          <button type="button" className="button button-ghost" onClick={toggle} aria-expanded={expanded}>
            {expanded ? 'Ocultar denuncias' : 'Ver denuncias'}
          </button>
          {!isOwnCase && (
            <>
              <button
                type="button"
                className="button button-primary"
                onClick={() => setPending('resolve')}
                disabled={busy}
              >
                Resolver caso
              </button>
              {showSuspend && (
                <button type="button" className="button button-danger" onClick={startSuspend} disabled={busy}>
                  Suspender cuenta
                </button>
              )}
            </>
          )}
        </div>
      )}

      {pending === 'resolve' && (
        <div role="group" aria-label="Confirmación" className="confirm-box">
          <p>
            ¿Resolver el caso de {name}? Se cierran todas sus denuncias pendientes.
            {account?.status === 'UNDER_REVIEW' && ' La cuenta se va a reactivar.'}
          </p>
          <div className="form-actions">
            <button type="button" className="button button-primary" onClick={() => void confirm()} disabled={busy}>
              Confirmar resolución
            </button>
            <button type="button" className="button button-ghost" onClick={() => setPending(null)} disabled={busy}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      {pending === 'suspend' && (
        <div role="group" aria-label="Confirmación" className="confirm-box confirm-box-danger">
          <label className="field">
            Motivo de la suspensión
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              maxLength={MAX_REASON_LENGTH}
              disabled={busy}
              rows={3}
              required
            />
          </label>
          <p className="muted field-hint">
            {reason.length}/{MAX_REASON_LENGTH}
          </p>
          <p>¿Suspender a {name}? Va a perder el acceso de inmediato y el caso se resuelve.</p>
          <div className="form-actions">
            <button
              type="button"
              className="button button-danger"
              onClick={() => void confirm()}
              disabled={busy || reason.trim() === ''}
            >
              Confirmar suspensión
            </button>
            <button type="button" className="button button-ghost" onClick={() => setPending(null)} disabled={busy}>
              Cancelar
            </button>
          </div>
        </div>
      )}

      {expanded && (
        <ul className="report-list" aria-label="Denuncias">
          {reportCase.reports.map((report) => {
            const reporter = reporters.get(report.reporterId)?.username ?? report.reporterId;
            return (
              <li key={report.id} className="report-item" aria-label={`Denuncia de ${reporter}`}>
                <span className="mono">{reporter}</span>
                <span>{REASON_LABELS[report.reason]}</span>
                <span className="muted">{formatDate(report.createdAt)}</span>
                {!isOwnCase && (
                  <button
                    type="button"
                    className="button button-ghost button-small"
                    onClick={() => void onDismiss(report)}
                    disabled={busy}
                  >
                    Descartar denuncia
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
