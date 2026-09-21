function identityBase(): string {
  const gateway = import.meta.env.VITE_GATEWAY_URL;
  if (!gateway) return (import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8080').replace(/\/+$/, '');
  const base = gateway.replace(/\/+$/, '');
  try {
    const url = new URL(base);
    if (!['http:', 'https:'].includes(url.protocol) || url.pathname !== '/api' || url.search || url.hash || url.username || url.password) throw new Error();
  } catch {
    throw new Error('VITE_GATEWAY_URL debe ser una URL HTTP(S) terminada en /api.');
  }
  return `${base}/identity`;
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

export async function logout(accessToken: string): Promise<void> {
  await fetch(`${identityBase()}/auth/logout`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}
