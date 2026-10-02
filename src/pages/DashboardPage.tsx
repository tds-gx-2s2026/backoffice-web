import { Link } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { ExportUsersPanel } from '../components/ExportUsersPanel';

export function DashboardPage() {
  const { session, logout } = useAuth();

  // Guardia defensiva: en la app real esta pantalla siempre está detrás de
  // ProtectedRoute, así que session nunca debería ser null acá.
  if (!session) {
    return null;
  }

  const isSuperAdmin = session.claims.role === 'SUPERADMIN';

  return (
    <main>
      <header>
        <h1>Backoffice</h1>
        <p>Rol: {session.claims.role}</p>
        <button type="button" onClick={() => void logout()}>
          Cerrar sesión
        </button>
      </header>
      <nav>
        <ul>
          <li>
            <Link to="/usuarios">Bloqueo de usuarios</Link>
          </li>
          {isSuperAdmin && (
            <li>
              <Link to="/administradores">Gestión de administradores</Link>
            </li>
          )}
        </ul>
      </nav>
      {/* CA.2 de #57: solo SUPERADMIN ve la exportación. El backend igual la restringe. */}
      {isSuperAdmin && <ExportUsersPanel accessToken={session.accessToken} />}
    </main>
  );
}
