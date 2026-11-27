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

/**
 * Estado de cuenta en Identity. El bloqueo administrativo es `SUSPENDED` (#54);
 * `UNDER_REVIEW` ("En revisión") lo pone #39 cuando una cuenta acumula denuncias.
 */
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

/** Fila del buscador (#53/#161): espejo de `AdminUserSummary` de identity-service. */
export interface AdminUserSummary {
  id: string;
  username: string;
  email: string;
  displayName: string | null;
  role: AdminRole;
  status: AccountStatus;
  createdAt: string;
  /**
   * Último login exitoso (#58/#172), ISO-8601. `null` si la cuenta nunca inició
   * sesión desde que Identity empezó a registrarlo.
   */
  lastLoginAt: string | null;
}

/** Página numerada del buscador: espejo de `AdminUserSearchPage`. */
export interface AdminUserPage {
  items: AdminUserSummary[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}

/**
 * Detalle de una cuenta (#53/#161): espejo de `AdminUserDetailResponse`. Un
 * contador en `null` significa que el servicio que lo aporta no respondió.
 */
export interface AdminUserDetail extends AdminUser {
  createdAt: string;
  followersCount: number | null;
  postsCount: number | null;
}

export interface SearchUsersParams {
  /** Texto parcial sobre email o handle, o un ID exacto; vacío lista todas las cuentas. */
  query: string;
  /** Página, empezando en 0. */
  page: number;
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

async function request<T = AdminUser>(authFetch: AuthFetch, path: string, init: RequestInit = {}): Promise<T> {
  const response = await authFetch(`${identityBase()}/admin/users${path}`, init);

  if (!response.ok) {
    const body: { error?: string } = await response.json().catch(() => ({}));
    throw new AdminApiError(response.status, body.error ?? 'No se pudo completar la acción');
  }

  return response.json() as Promise<T>;
}

/**
 * Búsqueda exacta por ID, email o handle. La usa la gestión de denuncias (#166)
 * para traer las cuentas de cada caso; las pantallas usan el buscador de #53.
 */
export function lookupUser(authFetch: AuthFetch, query: string): Promise<AdminUser> {
  return request(authFetch, `/lookup?q=${encodeURIComponent(query)}`);
}

/** Buscador del Backoffice (#53/#161): parcial por email o handle, o exacto por ID; páginas de 20. */
export function searchUsers(authFetch: AuthFetch, { query, page }: SearchUsersParams): Promise<AdminUserPage> {
  const params = new URLSearchParams();
  const trimmed = query.trim();
  if (trimmed) params.set('q', trimmed);
  params.set('page', String(page));
  return request<AdminUserPage>(authFetch, `?${params.toString()}`);
}

/** Detalle con estado, fecha de registro, seguidores y posts (#53/#161). */
export function getUserDetail(authFetch: AuthFetch, userId: string): Promise<AdminUserDetail> {
  return request<AdminUserDetail>(authFetch, `/${encodeURIComponent(userId)}`);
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
