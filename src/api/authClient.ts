const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8080';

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
  const response = await fetch(`${API_BASE_URL}/auth/admin/login`, {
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

export async function logout(accessToken: string): Promise<void> {
  await fetch(`${API_BASE_URL}/auth/logout`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}
