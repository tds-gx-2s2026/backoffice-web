import type { ReactNode } from 'react';
import { AuthContext, type AuthContextValue, type Session, type SessionEndReason } from './useAuth';

/**
 * Helper de test: inyecta una sesión arbitraria (o null) sin pasar por un
 * login real contra el backend. Solo para usar en *.test.tsx.
 */
export function AuthContextTestProvider({
  session,
  endReason = null,
  onLogout,
  authFetch,
  children,
}: {
  session: Session | null;
  endReason?: SessionEndReason | null;
  onLogout?: () => void;
  authFetch?: AuthContextValue['authFetch'];
  children: ReactNode;
}) {
  return (
    <AuthContext.Provider
      value={{
        session,
        endReason,
        login: async () => {},
        completeFirstLogin: async () => {},
        logout: async () => {
          onLogout?.();
        },
        authFetch: authFetch ?? ((url, init) => fetch(url, init)),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
