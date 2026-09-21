import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { GatewayConfigError, adminLogin, logout as apiLogout } from '../api/authClient';
import { decodeAccessToken, type AccessTokenClaims } from './jwt';

export interface Session {
  accessToken: string;
  refreshToken: string;
  claims: AccessTokenClaims;
}

interface AuthContextValue {
  session: Session | null;
  login: (identifier: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

// Exportado (además de useAuth) para que los tests puedan inyectar una sesión
// arbitraria sin pasar por un login real: ver AuthContextTestProvider.
export const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);

  const login = useCallback(async (identifier: string, password: string) => {
    const pair = await adminLogin(identifier, password);
    const claims = decodeAccessToken(pair.accessToken);
    setSession({ accessToken: pair.accessToken, refreshToken: pair.refreshToken, claims });
  }, []);

  const logout = useCallback(async () => {
    if (session) {
      await apiLogout(session.accessToken).catch((caught: unknown) => {
        // el logout es best-effort del lado del cliente: la sesión en memoria
        // se limpia igual aunque el backend no responda. Un error de config es
        // la excepción: no se reintenta nunca, así que al menos se registra
        // para no perder que la revocación no se llegó a pedir.
        if (caught instanceof GatewayConfigError) {
          console.error('[backoffice] logout no llegó al Gateway:', caught);
        }
      });
    }
    setSession(null);
  }, [session]);

  const value = useMemo(() => ({ session, login, logout }), [session, login, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth debe usarse dentro de un AuthProvider');
  }
  return context;
}
