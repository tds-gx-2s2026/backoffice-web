import type { ReactNode } from 'react';
import { AuthContext, type Session, type SessionEndReason } from './useAuth';

/**
 * Helper de test: inyecta una sesión arbitraria (o null) sin pasar por un
 * login real contra el backend. Solo para usar en *.test.tsx.
 */
export function AuthContextTestProvider({
  session,
  endReason = null,
  onLogout,
  children,
}: {
  session: Session | null;
  endReason?: SessionEndReason | null;
  onLogout?: () => void;
  children: ReactNode;
}) {
  return (
    <AuthContext.Provider
      value={{
        session,
        endReason,
        login: async () => {},
        logout: async () => {
          onLogout?.();
        },
        authFetch: (url, init) => fetch(url, init),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
