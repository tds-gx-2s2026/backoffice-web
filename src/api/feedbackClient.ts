import { AdminApiError, type AccountStatus, type AuthFetch } from './adminUsersClient';
import { identityBase } from './authClient';

export type FeedbackStatus = 'NEW' | 'READ' | 'RESOLVED';
export type DevicePlatform = 'ios' | 'android';
/** `OPEN` es la bandeja principal: nuevos y leídos. Los resueltos salen de ahí (CA.2 de #61). */
export type FeedbackFilter = 'OPEN' | 'RESOLVED' | 'ALL';

export const FEEDBACK_STATUS_LABELS: Record<FeedbackStatus, string> = {
  NEW: 'Nuevo',
  READ: 'Leído',
  RESOLVED: 'Resuelto',
};

export const PLATFORM_LABELS: Record<DevicePlatform, string> = {
  ios: 'iOS',
  android: 'Android',
};

/**
 * Un reporte de la bandeja (espejo de `AdminFeedbackItem` en identity-service).
 * El texto, la plataforma y la versión son los que manda la app en #16.
 */
export interface FeedbackItem {
  id: string;
  userId: string;
  /** `null` si la cuenta se eliminó: Identity no conserva el handle de una cuenta eliminada. */
  username: string | null;
  /** `null` solo si la cuenta ya no existe. */
  userStatus: AccountStatus | null;
  content: string;
  platform: DevicePlatform;
  appVersion: string;
  status: FeedbackStatus;
  createdAt: string;
  readAt: string | null;
  resolvedAt: string | null;
  resolvedBy: string | null;
}

export interface FeedbackPage {
  items: FeedbackItem[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

async function request<T>(authFetch: AuthFetch, path: string, init: RequestInit = {}): Promise<T> {
  const response = await authFetch(`${identityBase()}/admin/feedback${path}`, init);

  if (!response.ok) {
    const body: { error?: string } = await response.json().catch(() => ({}));
    throw new AdminApiError(response.status, body.error ?? 'No se pudo completar la acción');
  }

  return response.json() as Promise<T>;
}

export function listFeedback(authFetch: AuthFetch, status: FeedbackFilter, page: number): Promise<FeedbackPage> {
  return request(authFetch, `?status=${status}&page=${page}`);
}

/** Marca un reporte como leído; sigue en la bandeja principal. Devuelve el reporte actualizado. */
export function markFeedbackRead(authFetch: AuthFetch, id: string): Promise<FeedbackItem> {
  return request(authFetch, `/${encodeURIComponent(id)}/read`, { method: 'POST' });
}

/** Marca un reporte como resuelto y lo saca de la bandeja principal. */
export function resolveFeedback(authFetch: AuthFetch, id: string): Promise<FeedbackItem> {
  return request(authFetch, `/${encodeURIComponent(id)}/resolve`, { method: 'POST' });
}
