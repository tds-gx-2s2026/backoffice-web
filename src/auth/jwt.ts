export type AdminRole = 'USER' | 'MODERATOR' | 'SUPERADMIN';

export interface AccessTokenClaims {
  sub: string;
  role: AdminRole;
  sid: string;
}

/**
 * El access token no se pudo leer. Es una respuesta inesperada del backend,
 * no un problema de conexión: la UI no debe sugerir "reintentá".
 */
export class InvalidAccessTokenError extends Error {
  constructor(message = 'Token de acceso con formato inválido') {
    super(message);
    this.name = 'InvalidAccessTokenError';
  }
}

const ROLES: readonly AdminRole[] = ['USER', 'MODERATOR', 'SUPERADMIN'];

/**
 * Decodifica el payload del JWT solo para gatear la navegación (qué pantallas
 * mostrar). No es una verificación de firma: cada request sigue siendo
 * autorizado por el backend, esto es puramente cosmético del lado del cliente.
 */
export function decodeAccessToken(token: string): AccessTokenClaims {
  const segments = token.split('.');
  if (segments.length !== 3) {
    throw new InvalidAccessTokenError();
  }

  let payload: Partial<AccessTokenClaims>;
  try {
    const base64 = segments[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    payload = JSON.parse(atob(padded)) as Partial<AccessTokenClaims>;
  } catch {
    throw new InvalidAccessTokenError();
  }

  // Sin rol válido no hay forma de decidir la navegación: mejor fallar acá que
  // mostrar un dashboard a medias.
  if (
    typeof payload?.sub !== 'string' ||
    typeof payload.sid !== 'string' ||
    !ROLES.includes(payload.role as AdminRole)
  ) {
    throw new InvalidAccessTokenError('Token de acceso sin los datos esperados');
  }

  return { sub: payload.sub, role: payload.role as AdminRole, sid: payload.sid };
}
