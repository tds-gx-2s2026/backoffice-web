import type { AdminRole } from '../auth/jwt';
import type { AuthContextValue } from '../auth/useAuth';
import { identityBase } from './authClient';

export type ExportableStatus = 'ACTIVE' | 'SUSPENDED';

export interface ExportUsersFilters {
  /** Texto parcial sobre email o handle; vacío no filtra. */
  query?: string;
  /** Vacío exporta activas y suspendidas. Las eliminadas nunca se exportan. */
  status?: ExportableStatus | '';
}

export class ExportUsersError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ExportUsersError';
    this.status = status;
  }
}

/**
 * Exportación CSV de usuarios (#57/#170). Exclusiva de SUPERADMIN: el Gateway y
 * Identity devuelven 403 a cualquier otro rol, así que el error se propaga con
 * su status para que la pantalla lo explique.
 */
export async function exportUsersCsv(accessToken: string, filters: ExportUsersFilters): Promise<Blob> {
  const params = new URLSearchParams();
  const query = filters.query?.trim();
  if (query) params.set('q', query);
  if (filters.status) params.set('status', filters.status);
  const search = params.toString();

  const response = await fetch(`${identityBase()}/admin/users/export${search ? `?${search}` : ''}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!response.ok) {
    const body: { error?: string } = await response.json().catch(() => ({}));
    throw new ExportUsersError(response.status, body.error ?? 'No se pudo exportar');
  }

  return response.blob();
}

/** Estado de cuenta en Identity. El bloqueo administrativo es `SUSPENDED` (#54). */
export type AccountStatus = 'ACTIVE' | 'UNDER_REVIEW' | 'SUSPENDED' | 'DELETED';

/** Espejo de `AdminUserResponse` de identity-service. */
export interface AdminUser {
  id: string;
  username: string;
  email: string;
  displayName: string | null;
  role: AdminRole;
  status: AccountStatus;
  /** Datos de la última suspensión: se conservan al reactivar (#162). */
  suspensionReason: string | null;
  suspendedAt: string | null;
  suspendedBy: string | null;
}

export class AdminApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'AdminApiError';
    this.status = status;
  }
}

/**
 * El `authFetch` de `useAuth`: pone el Bearer y, ante un 401, renueva la sesión
 * una vez y reintenta una vez.
 */
export type AuthFetch = AuthContextValue['authFetch'];

async function request(authFetch: AuthFetch, path: string, init: RequestInit = {}): Promise<AdminUser> {
  const response = await authFetch(`${identityBase()}/admin/users${path}`, init);

  if (!response.ok) {
    const body: { error?: string } = await response.json().catch(() => ({}));
    throw new AdminApiError(response.status, body.error ?? 'No se pudo completar la acción');
  }

  return response.json() as Promise<AdminUser>;
}

/** Búsqueda exacta por ID, email o handle (no es el buscador de #53). */
export function lookupUser(authFetch: AuthFetch, query: string): Promise<AdminUser> {
  return request(authFetch, `/lookup?q=${encodeURIComponent(query)}`);
}

export function suspendUser(authFetch: AuthFetch, userId: string, reason: string): Promise<AdminUser> {
  return request(authFetch, `/${encodeURIComponent(userId)}/suspend`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
}

export function reactivateUser(authFetch: AuthFetch, userId: string): Promise<AdminUser> {
  return request(authFetch, `/${encodeURIComponent(userId)}/reactivate`, { method: 'POST' });
}
