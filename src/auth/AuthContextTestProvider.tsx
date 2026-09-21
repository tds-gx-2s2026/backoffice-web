import type { ReactNode } from 'react';
import { AuthContext, type Session } from './AuthContext';

/**
 * Helper de test: inyecta una sesión arbitraria (o null) sin pasar por un
 * login real contra el backend. Solo para usar en *.test.tsx.
 */
export function AuthContextTestProvider({
  session,
  onLogout,
  children,
}: {
  session: Session | null;
  onLogout?: () => void;
  children: ReactNode;
}) {
  return (
    <AuthContext.Provider
      value={{
        session,
        login: async () => {},
        logout: async () => {
          onLogout?.();
        },
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
