import { Link } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { AppShell } from '../components/AppShell';
import { AuthLayout } from '../components/AuthLayout';

export function NotFoundPage() {
  const { session } = useAuth();

  if (session) {
    return (
      <AppShell>
        <header className="page-header">
          <h1>Página no encontrada</h1>
          <p className="page-lead">La dirección no existe en el Backoffice.</p>
        </header>
        <section className="card">
          <p className="muted">Revisá el enlace o volvé a la pantalla principal.</p>
          <div className="form-actions">
            <Link to="/" className="button button-primary">
              Volver al inicio
            </Link>
          </div>
        </section>
      </AppShell>
    );
  }

  return (
    <AuthLayout>
      <h1>Página no encontrada</h1>
      <p className="muted">La dirección no existe en el Backoffice.</p>
      <div className="form-actions">
        <Link to="/" className="button button-primary">
          Volver al inicio
        </Link>
      </div>
    </AuthLayout>
  );
}
