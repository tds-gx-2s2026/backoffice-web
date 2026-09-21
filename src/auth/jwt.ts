export type AdminRole = 'USER' | 'MODERATOR' | 'SUPERADMIN';

export interface AccessTokenClaims {
  sub: string;
  role: AdminRole;
  sid: string;
}

/**
 * Decodifica el payload del JWT solo para gatear la navegación (qué pantallas
 * mostrar). No es una verificación de firma: cada request sigue siendo
 * autorizado por el backend, esto es puramente cosmético del lado del cliente.
 */
export function decodeAccessToken(token: string): AccessTokenClaims {
  const segments = token.split('.');
  if (segments.length !== 3) {
    throw new Error('Token de acceso con formato inválido');
  }

  const base64 = segments[1].replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
  const json = atob(padded);
  return JSON.parse(json) as AccessTokenClaims;
}
