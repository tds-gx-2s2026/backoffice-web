import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import type { AdminRole } from '../auth/jwt';
import { useAuth } from '../auth/useAuth';

export function ProtectedRoute({
  children,
  roles,
}: {
  children: ReactNode;
  /** Si se indica, un rol fuera de la lista vuelve al dashboard. */
  roles?: readonly AdminRole[];
}) {
  const { session } = useAuth();

  if (!session) {
    return <Navigate to="/login" replace />;
  }

  // Es solo navegación: el backend vuelve a validar el rol en cada pedido.
  if (roles && !roles.includes(session.claims.role)) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}
