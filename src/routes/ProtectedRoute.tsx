import type { ReactNode } from 'react';
import { Link, Navigate } from 'react-router-dom';
import type { AdminRole } from '../auth/jwt';
import { useAuth } from '../auth/useAuth';
import { AppShell } from '../components/AppShell';

export function ProtectedRoute({
  children,
  roles,
}: {
  children: ReactNode;
  /** Si se indica, un rol fuera de la lista muestra una pantalla 403 dentro del shell. */
  roles?: readonly AdminRole[];
}) {
  const { session, endReason, logout } = useAuth();

  if (!session) {
    return <Navigate to="/login" replace state={endReason ? { endReason } : undefined} />;
  }

  // Es solo navegación: el backend vuelve a validar el rol en cada pedido.
  if (roles && !roles.includes(session.claims.role)) {
    return (
      <AppShell>
        <header className="page-header">
          <h1>No tenés permisos para ver esta sección</h1>
          <p className="page-lead">Error 403 · Tu rol actual no tiene acceso a esta sección.</p>
        </header>
        <section className="card" aria-label="Sin permisos">
          <p className="muted">
            Podés volver al inicio o cerrar sesión para ingresar con otra cuenta.
          </p>
          <div className="form-actions">
            <Link to="/" className="button button-primary">
              Volver al inicio
            </Link>
            <button type="button" className="button button-ghost" onClick={() => void logout()}>
              Cerrar sesión
            </button>
          </div>
        </section>
      </AppShell>
    );
  }

  return <>{children}</>;
}
