import { Link } from 'react-router-dom';
import { AuthLayout } from '../components/AuthLayout';

export function NotFoundPage() {
  return (
    <AuthLayout>
      <h1>Página no encontrada</h1>
      <p className="muted">La dirección no existe en el Backoffice.</p>
      <Link to="/" className="button button-primary">
        Volver al inicio
      </Link>
    </AuthLayout>
  );
}
