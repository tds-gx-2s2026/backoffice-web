import { useState, type FormEvent } from 'react';
import { AdminLoginError } from '../api/authClient';
import { useAuth } from '../auth/useAuth';
import { AuthLayout } from '../components/AuthLayout';

/**
 * Cambio obligatorio de la contraseña temporal (#50, CA.1). Reusa el
 * identificador y la temporal que el admin ya escribió en el login; si sale
 * bien queda logueado y LoginPage lo redirige al dashboard.
 */
export function FirstPasswordForm({
  identifier,
  temporaryPassword,
  onCancel,
}: {
  identifier: string;
  temporaryPassword: string;
  onCancel: () => void;
}) {
  const { completeFirstLogin } = useAuth();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (newPassword !== confirmPassword) {
      setError('Las contraseñas no coinciden.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await completeFirstLogin(identifier, temporaryPassword, newPassword, confirmPassword);
    } catch (caught) {
      setError(
        caught instanceof AdminLoginError
          ? caught.message
          : 'No se pudo conectar con el servidor. Intentá de nuevo.',
      );
      setLoading(false);
    }
  }

  return (
    <AuthLayout>
      <h1>Cambiá tu contraseña temporal</h1>
      <p className="muted">
        Es tu primer ingreso: elegí una contraseña nueva para entrar al Backoffice. Tiene que tener
        al menos 8 caracteres, una mayúscula y un número.
      </p>
      <form className="form-stack" onSubmit={(event) => void handleSubmit(event)}>
        <label className="field">
          Nueva contraseña
          <input
            type="password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            disabled={loading}
            autoComplete="new-password"
            required
          />
        </label>
        <label className="field">
          Repetí la nueva contraseña
          <input
            type="password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            disabled={loading}
            autoComplete="new-password"
            required
          />
        </label>
        <div className="form-actions">
          <button type="submit" className="button button-primary" disabled={loading}>
            {loading ? 'Guardando…' : 'Guardar y entrar'}
          </button>
          <button type="button" className="button button-ghost" onClick={onCancel} disabled={loading}>
            Volver
          </button>
        </div>
      </form>
      {error && <p role="alert" className="notice notice-error">{error}</p>}
    </AuthLayout>
  );
}
