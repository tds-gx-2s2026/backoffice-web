import { Link } from 'react-router-dom';

export function NotFoundPage() {
  return (
    <main>
      <h1>Página no encontrada</h1>
      <p>La dirección no existe en el Backoffice.</p>
      <Link to="/">Volver al inicio</Link>
    </main>
  );
}
