import type { AuthContextValue } from '../auth/useAuth';
import { AdminApiError } from './adminsClient';
import { identityBase } from './authClient';

export { AdminApiError };

type AuthFetch = AuthContextValue['authFetch'];

/** Espejo de un registro de `GET /admin/audit-logs` (#55). */
export interface AuditLogEntry {
  id: number;
  createdAt: string;
  actorId: string;
  /** Copia del email del admin tomada al momento de la acción. */
  actorEmail: string;
  /** Código de la acción; puede llegar uno que el Backoffice todavía no conoce. */
  action: string;
  /** `null` cuando la acción no afecta una cuenta (exportación). */
  targetUserId: string | null;
  /** Handle actual de la cuenta afectada; `null` si no hay, no existe o está eliminada. */
  targetUsername: string | null;
  /** Viaja como se guardó: el motivo de un bloqueo llega con las entidades HTML escapadas. */
  detail: string | null;
}

export interface AuditLogPage {
  items: AuditLogEntry[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

/**
 * Una página del log de auditoría (20 registros, lo más reciente primero).
 * Exclusivo de SUPERADMIN: el Gateway e Identity responden 403 a otro rol.
 */
export async function listAuditLogs(authFetch: AuthFetch, page: number): Promise<AuditLogPage> {
  const response = await authFetch(`${identityBase()}/admin/audit-logs?page=${page}`);

  if (!response.ok) {
    const body: { error?: string } = await response.json().catch(() => ({}));
    throw new AdminApiError(response.status, body.error ?? 'No se pudo cargar el registro de auditoría');
  }

  return response.json() as Promise<AuditLogPage>;
}
