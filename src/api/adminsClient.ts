import { identityBase } from './authClient';
import type { AdminRole } from '../auth/jwt';

/** authFetch de useAuth: agrega el token y renueva la sesión ante un 401. */
type AuthFetch = (url: string, init?: RequestInit) => Promise<Response>;

export type ManagedRole = Exclude<AdminRole, 'USER'>;

export interface AdminAccount {
  id: string;
  email: string;
  username: string;
  displayName: string;
  role: ManagedRole;
  status: 'ACTIVE' | 'SUSPENDED' | 'DELETED';
  mustChangePassword: boolean;
  temporaryPasswordExpiresAt: string | null;
}

export interface TemporaryCredential {
  admin: AdminAccount;
  temporaryPassword: string;
  temporaryPasswordExpiresAt: string;
}

export interface NewAdmin {
  email: string;
  username: string;
  displayName: string;
  role: ManagedRole;
}

export class AdminApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'AdminApiError';
    this.status = status;
  }
}

async function parse<T>(response: Response, fallback: string): Promise<T> {
  if (!response.ok) {
    const body: { error?: string } = await response.json().catch(() => ({}));
    throw new AdminApiError(response.status, body.error ?? fallback);
  }
  return response.json() as Promise<T>;
}

export async function listAdmins(authFetch: AuthFetch): Promise<AdminAccount[]> {
  const response = await authFetch(`${identityBase()}/admin/admins`);
  return parse(response, 'No se pudo cargar la lista de administradores');
}

export async function createAdmin(authFetch: AuthFetch, admin: NewAdmin): Promise<TemporaryCredential> {
  const response = await authFetch(`${identityBase()}/admin/admins`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(admin),
  });
  return parse(response, 'No se pudo crear el administrador');
}

export async function regenerateTemporaryPassword(
  authFetch: AuthFetch,
  adminId: string,
): Promise<TemporaryCredential> {
  const response = await authFetch(
    `${identityBase()}/admin/admins/${encodeURIComponent(adminId)}/temporary-password`,
    { method: 'POST' },
  );
  return parse(response, 'No se pudo generar una nueva contraseña temporal');
}
