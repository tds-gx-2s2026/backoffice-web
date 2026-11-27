import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { AdminLoginError, GatewayConfigError, PASSWORD_CHANGE_REQUIRED } from '../api/authClient';
import { InvalidAccessTokenError } from '../auth/jwt';
import { useAuth, type SessionEndReason } from '../auth/useAuth';
import { AuthLayout } from '../components/AuthLayout';
import { FirstPasswordForm } from './FirstPasswordForm';

const END_REASON_MESSAGES: Record<SessionEndReason, string> = {
  expired: 'Tu sesión venció. Volvé a ingresar.',
  suspended: 'Tu cuenta fue suspendida y se cerró la sesión.',
};

function readLocationEndReason(state: unknown, searchParams: URLSearchParams): SessionEndReason | null {
  if (state && typeof state === 'object' && 'endReason' in state) {
    const candidate = (state as { endReason?: unknown }).endReason;
    if (candidate === 'expired' || candidate === 'suspended') {
      return candidate;
    }
  }
  const reason = searchParams.get('motivo');
  if (reason === 'vencida' || searchParams.get('expired') === '1') {
    return 'expired';
  }
  return null;
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
}

export function LoginPage() {
  const { session, endReason, login } = useAuth();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [locked, setLocked] = useState(false);
  const [lockedUntil, setLockedUntil] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mustChangePassword, setMustChangePassword] = useState(false);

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
      // Con la sesión ya creada, el próximo render redirige al dashboard.
      await login(identifier, password);
    } catch (caught) {
      if (caught instanceof AdminLoginError && caught.code === PASSWORD_CHANGE_REQUIRED) {
        // Credenciales correctas pero con contraseña temporal: sin tokens hasta cambiarla.
        setMustChangePassword(true);
      } else if (caught instanceof AdminLoginError) {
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
      } else if (caught instanceof InvalidAccessTokenError) {
        // El login funcionó pero el token no se puede leer: es un problema del
        // backend, no de la red, así que reintentar tampoco lo resuelve.
        console.error('[backoffice] el login devolvió un token ilegible:', caught);
        setError(
          'El servidor respondió algo inesperado al iniciar sesión. ' +
            'Avisale al equipo: reintentar no lo va a resolver.',
        );
      } else {
        setError('No se pudo conectar con el servidor. Intentá de nuevo.');
      }
      setLoading(false);
    }
  }

  // Un admin ya logueado que entra a /login va directo al dashboard.
  if (session) {
    return <Navigate to="/" replace />;
  }

  if (mustChangePassword) {
    return (
      <FirstPasswordForm
        identifier={identifier}
        temporaryPassword={password}
        onCancel={() => {
          setMustChangePassword(false);
          setPassword('');
        }}
      />
    );
  }

  const disabled = loading || locked;
  const visibleEndReason = endReason ?? readLocationEndReason(location.state, searchParams);

  return (
    <AuthLayout>
      <h1>Backoffice — Ingreso de administradores</h1>
      <p className="muted">Solo para cuentas de moderación y superadmin.</p>
      <form className="form-stack" onSubmit={(event) => void handleSubmit(event)}>
        <label className="field">
          Email o usuario
          <input
            value={identifier}
            onChange={(event) => setIdentifier(event.target.value)}
            disabled={disabled}
            autoComplete="username"
            required
          />
        </label>
        <label className="field">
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
        <button type="submit" className="button button-primary button-block" disabled={disabled}>
          {loading ? 'Ingresando…' : 'Ingresar'}
        </button>
      </form>
      {error ? (
        <p role="alert" className="notice notice-error">
          {error}
          {lockedUntil && ` Podés volver a intentar a las ${formatTime(lockedUntil)}.`}
        </p>
      ) : (
        visibleEndReason && (
          <p role="status" className="notice notice-warn">
            {END_REASON_MESSAGES[visibleEndReason]}
          </p>
        )
      )}
    </AuthLayout>
  );
}
