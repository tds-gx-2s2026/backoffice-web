import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AdminLoginError } from '../api/authClient';
import { useAuth } from '../auth/AuthContext';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setLocked(false);
    try {
      await login(identifier, password);
      navigate('/', { replace: true });
    } catch (caught) {
      if (caught instanceof AdminLoginError) {
        setLocked(caught.status === 423);
        setError(caught.message);
      } else {
        setError('No se pudo conectar con el servidor. Intentá de nuevo.');
      }
      setLoading(false);
    }
  }

  const disabled = loading || locked;

  return (
    <main>
      <h1>Backoffice — Ingreso de administradores</h1>
      <form onSubmit={(event) => void handleSubmit(event)}>
        <label>
          Email o usuario
          <input
            value={identifier}
            onChange={(event) => setIdentifier(event.target.value)}
            disabled={disabled}
            autoComplete="username"
            required
          />
        </label>
        <label>
          Contraseña
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={disabled}
            autoComplete="current-password"
            required
          />
        </label>
        <button type="submit" disabled={disabled}>
          {loading ? 'Ingresando…' : 'Ingresar'}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
