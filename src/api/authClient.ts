import { resolveIdentityBase } from './gatewayBase';

export { GatewayConfigError } from './gatewayBase';

export function identityBase(): string {
  // Se resuelve en cada llamada y no a nivel de módulo por dos razones: los
  // valores de import.meta.env son constantes inlineadas en build (no hay nada
  // que memorizar), y así vi.stubEnv puede reconfigurarlos por test sin
  // resetear el módulo. Las propiedades se pasan explícitas para que Vite las
  // reemplace de forma estática.
  return resolveIdentityBase({
    VITE_GATEWAY_URL: import.meta.env.VITE_GATEWAY_URL,
    VITE_API_BASE_URL: import.meta.env.VITE_API_BASE_URL,
  });
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  expiresIn: number;
}

export class AdminLoginError extends Error {
  readonly status: number;
  /** Instante ISO-8601 hasta el que la cuenta queda bloqueada (solo en 423). */
  readonly lockedUntil?: string;

  constructor(status: number, message: string, lockedUntil?: string) {
    super(message);
    this.name = 'AdminLoginError';
    this.status = status;
    this.lockedUntil = lockedUntil;
  }
}

export async function adminLogin(identifier: string, password: string): Promise<TokenPair> {
  const response = await fetch(`${identityBase()}/auth/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
  });

  if (!response.ok) {
    const body: { error?: string; lockedUntil?: string } = await response.json().catch(() => ({}));
    throw new AdminLoginError(
      response.status,
      body.error ?? 'No se pudo iniciar sesión',
      body.lockedUntil,
    );
  }

  return response.json() as Promise<TokenPair>;
}

/**
 * El servidor rechazó el refresh token (401 revocado/vencido, 403 cuenta
 * suspendida). Distinto de una falla de red: solo esto termina la sesión.
 */
export class SessionRefreshError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`El servidor rechazó la renovación de la sesión (${status})`);
    this.name = 'SessionRefreshError';
    this.status = status;
  }
}

/**
 * Pide un par nuevo. El backend rota el refresh token: el que se presenta
 * queda revocado, así que el par devuelto reemplaza al anterior sí o sí.
 */
export async function refreshTokens(refreshToken: string): Promise<TokenPair> {
  const response = await fetch(`${identityBase()}/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
  });

  if (!response.ok) {
    throw new SessionRefreshError(response.status);
  }

  return response.json() as Promise<TokenPair>;
}

export async function logout(accessToken: string): Promise<void> {
  await fetch(`${identityBase()}/auth/logout`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}
