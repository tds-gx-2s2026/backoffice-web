import type { AdminRole } from '../auth/jwt';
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
export type AccountStatus = 'ACTIVE' | 'SUSPENDED' | 'DELETED';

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

async function request(accessToken: string, path: string, init: RequestInit = {}): Promise<AdminUser> {
  const response = await fetch(`${identityBase()}/admin/users${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${accessToken}`, ...init.headers },
  });

  if (!response.ok) {
    const body: { error?: string } = await response.json().catch(() => ({}));
    throw new AdminApiError(response.status, body.error ?? 'No se pudo completar la acción');
  }

  return response.json() as Promise<AdminUser>;
}

/** Búsqueda exacta por ID, email o handle (no es el buscador de #53). */
export function lookupUser(accessToken: string, query: string): Promise<AdminUser> {
  return request(accessToken, `/lookup?q=${encodeURIComponent(query)}`);
}

export function suspendUser(accessToken: string, userId: string, reason: string): Promise<AdminUser> {
  return request(accessToken, `/${encodeURIComponent(userId)}/suspend`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
}

export function reactivateUser(accessToken: string, userId: string): Promise<AdminUser> {
  return request(accessToken, `/${encodeURIComponent(userId)}/reactivate`, { method: 'POST' });
}
