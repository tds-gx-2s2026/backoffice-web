import { createContext, useContext } from 'react';
import type { AccessTokenClaims } from './jwt';

export interface Session {
  accessToken: string;
  refreshToken: string;
  claims: AccessTokenClaims;
}

/** Por qué terminó la sesión sin que el admin cerrara sesión. */
export type SessionEndReason = 'expired' | 'suspended';

export interface AuthContextValue {
  session: Session | null;
  /** null si la sesión actual (o la falta de ella) es por un login/logout normal. */
  endReason: SessionEndReason | null;
  login: (identifier: string, password: string) => Promise<void>;
  /** Cambia la contraseña temporal (primer ingreso de un admin) y abre la sesión. */
  completeFirstLogin: (
    identifier: string,
    temporaryPassword: string,
    newPassword: string,
    confirmNewPassword: string,
  ) => Promise<void>;
  logout: () => Promise<void>;
  /**
   * fetch con el access token. Ante un 401 renueva la sesión una vez y
   * reintenta una vez; si no se puede renovar, la sesión termina.
   */
  authFetch: (url: string, init?: RequestInit) => Promise<Response>;
}

// Exportado (además de useAuth) para que los tests puedan inyectar una sesión
// arbitraria sin pasar por un login real: ver AuthContextTestProvider.
export const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth debe usarse dentro de un AuthProvider');
  }
  return context;
}
