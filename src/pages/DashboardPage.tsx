import { useAuth } from '../auth/useAuth';
import { AppShell } from '../components/AppShell';
import { ExportUsersPanel } from '../components/ExportUsersPanel';

export function DashboardPage() {
  const { session } = useAuth();

  // Guardia defensiva: en la app real esta pantalla siempre está detrás de
  // ProtectedRoute, así que session nunca debería ser null acá.
  if (!session) {
    return null;
  }

  const isSuperAdmin = session.claims.role === 'SUPERADMIN';

  return (
    <AppShell>
      <header className="page-header">
        <h1>Inicio</h1>
        <p className="page-lead">Herramientas para administrar las cuentas de udesa-x.</p>
      </header>
      {/* CA.2 de #57: solo SUPERADMIN ve la exportación. El backend igual la restringe. */}
      {isSuperAdmin ? (
        <ExportUsersPanel accessToken={session.accessToken} />
      ) : (
        <section className="card card-empty">
          <h2>Moderación de cuentas</h2>
          <p className="muted">Desde Usuarios podés buscar cuentas, ver su actividad y bloquearlas o reactivarlas.</p>
        </section>
      )}
    </AppShell>
  );
}
