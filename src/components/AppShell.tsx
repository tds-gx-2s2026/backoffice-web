import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';

/**
 * Marco común de las pantallas logueadas: navegación lateral con el rol y el
 * cierre de sesión abajo. Los links dependen del rol solo para navegar; el
 * backend vuelve a validar cada pedido.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const { session, logout } = useAuth();

  if (!session) {
    return <main className="page">{children}</main>;
  }

  const isSuperAdmin = session.claims.role === 'SUPERADMIN';

  return (
    <div className="shell">
      <aside className="sidebar">
        <p className="brand">
          udesa-x <span className="brand-tag">Backoffice</span>
        </p>
        <nav aria-label="Secciones">
          <ul className="nav-list">
            <li>
              <NavLink to="/" end className="nav-link">
                Inicio
              </NavLink>
            </li>
            <li>
              <NavLink to="/usuarios" className="nav-link">
                Usuarios
              </NavLink>
            </li>
            <li>
              <NavLink to="/denuncias" className="nav-link">
                Denuncias
              </NavLink>
            </li>
            <li>
              <NavLink to="/feedback" className="nav-link">
                Feedback
              </NavLink>
            </li>
            {isSuperAdmin && (
              <li>
                <NavLink to="/administradores" className="nav-link">
                  Gestión de administradores
                </NavLink>
              </li>
            )}
            {isSuperAdmin && (
              <li>
                <NavLink to="/auditoria" className="nav-link">
                  Auditoría
                </NavLink>
              </li>
            )}
          </ul>
        </nav>
        <p className="role-badge">Rol: {session.claims.role}</p>
        <div className="sidebar-footer">
          <button type="button" className="button button-chalk" onClick={() => void logout()}>
            Cerrar sesión
          </button>
        </div>
      </aside>
      <main className="page">{children}</main>
    </div>
  );
}
