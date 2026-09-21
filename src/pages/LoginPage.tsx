import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AdminLoginError, GatewayConfigError } from '../api/authClient';
import { useAuth } from '../auth/AuthContext';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [locked, setLocked] = useState(false);
  const [lockedUntil, setLockedUntil] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // CA.3: el formulario debe rehabilitarse solo al cumplirse el bloqueo, sin
  // depender de que el usuario recargue la página. lockedUntil solo llega acá
  // ya validado como "todavía en el futuro" (ver handleSubmit), así que el
  // efecto solo programa el timer, sin casos borde que resolver en el mount.
  useEffect(() => {
    if (!lockedUntil) {
      return;
    }
    const remainingMs = new Date(lockedUntil).getTime() - Date.now();
    const timer = setTimeout(() => {
      setLocked(false);
      setLockedUntil(null);
      setError(null);
    }, remainingMs);
    return () => clearTimeout(timer);
  }, [lockedUntil]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setLocked(false);
    setLockedUntil(null);
    try {
      await login(identifier, password);
      navigate('/', { replace: true });
    } catch (caught) {
      if (caught instanceof AdminLoginError) {
        const isLockedResponse = caught.status === 423;
        // Si el backend mandó lockedUntil pero ya pasó (reloj desalineado,
        // respuesta demorada), no tiene sentido armar un timer: se trata
        // como si no hubiera lockedUntil.
        const stillInFuture =
          caught.lockedUntil !== undefined &&
          new Date(caught.lockedUntil).getTime() - Date.now() > 0;
        setLocked(isLockedResponse);
        setLockedUntil(isLockedResponse && stillInFuture ? caught.lockedUntil! : null);
        setError(caught.message);
      } else if (caught instanceof GatewayConfigError) {
        // Un error de config no se arregla reintentando: hay que distinguirlo
        // de una caída del Gateway o de un rechazo de CORS, y dejar rastro en
        // la consola para que sea diagnosticable desde el navegador.
        console.error('[backoffice] configuración de la entrada pública inválida:', caught);
        setError(
          'El Backoffice está mal configurado y no puede contactar al Gateway. ' +
            'Avisale al equipo: reintentar no lo va a resolver.',
        );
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
