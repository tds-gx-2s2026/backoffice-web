import {
  FEEDBACK_STATUS_LABELS,
  PLATFORM_LABELS,
  type FeedbackItem,
  type FeedbackStatus,
} from '../api/feedbackClient';
import { STATUS_LABELS, STATUS_TONES } from '../utils/accountStatus';
import { formatDate } from '../utils/formatDate';

const STATUS_TONE: Record<FeedbackStatus, 'ok' | 'warn' | 'muted'> = {
  NEW: 'warn',
  READ: 'muted',
  RESOLVED: 'ok',
};

interface FeedbackCardProps {
  item: FeedbackItem;
  /** Hay una acción en curso en la página: todas las acciones se deshabilitan. */
  busy: boolean;
  onMarkRead: (item: FeedbackItem) => void;
  onResolve: (item: FeedbackItem) => void;
}

/** Un reporte de la bandeja de feedback (#61, CA.1): texto, usuario, dispositivo y fecha. */
export function FeedbackCard({ item, busy, onMarkRead, onResolve }: FeedbackCardProps) {
  const author = item.username ?? item.userId;

  return (
    <article
      className={`card feedback-card${item.status === 'NEW' ? ' feedback-card-new' : ''}`}
      aria-label={`Reporte de ${author}`}
    >
      <div className="case-header">
        <span className={`status status-${STATUS_TONE[item.status]}`}>{FEEDBACK_STATUS_LABELS[item.status]}</span>
        <time className="muted feedback-date" dateTime={item.createdAt}>
          {formatDate(item.createdAt)}
        </time>
      </div>

      <p className="feedback-message">{item.content}</p>

      <dl className="feedback-meta">
        <div>
          <dt>Usuario</dt>
          <dd>
            {item.username && <span className="mono">{item.username} </span>}
            <span className="mono muted">{item.userId}</span>
            {item.userStatus === null && <span className="muted"> · Cuenta no disponible</span>}
            {item.userStatus && item.userStatus !== 'ACTIVE' && (
              <>
                {' '}
                <span className={`status status-${STATUS_TONES[item.userStatus]}`}>
                  {STATUS_LABELS[item.userStatus]}
                </span>
              </>
            )}
          </dd>
        </div>
        <div>
          <dt>Dispositivo</dt>
          <dd>
            {PLATFORM_LABELS[item.platform] ?? item.platform} · App {item.appVersion}
          </dd>
        </div>
      </dl>

      {item.status !== 'RESOLVED' && (
        <div className="form-actions">
          {item.status === 'NEW' && (
            <button type="button" className="button button-ghost" onClick={() => onMarkRead(item)} disabled={busy}>
              Marcar como leído
            </button>
          )}
          <button type="button" className="button button-primary" onClick={() => onResolve(item)} disabled={busy}>
            Marcar como resuelto
          </button>
        </div>
      )}
    </article>
  );
}
