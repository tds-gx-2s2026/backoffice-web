import { useEffect, useState, type FormEvent } from 'react';
import {
  createAdmin,
  listAdmins,
  regenerateTemporaryPassword,
  type AdminAccount,
  type ManagedRole,
  type TemporaryCredential,
} from '../api/adminsClient';
import { useAuth } from '../auth/useAuth';
import { AppShell } from '../components/AppShell';
import { LoadErrorBanner } from '../components/LoadErrorBanner';
import { adminErrorMessage, isRetryableError } from '../utils/adminErrorMessage';

const ROLE_LABELS: Record<ManagedRole, string> = {
  MODERATOR: 'Moderador',
  SUPERADMIN: 'SuperAdmin',
};

interface LoadError {
  message: string;
  retryable: boolean;
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' });
}

function describeStatus(admin: AdminAccount): string {
  if (admin.status === 'SUSPENDED') {
    return 'Suspendido';
  }
  if (!admin.mustChangePassword) {
    return 'Activo';
  }
  const expiresAt = admin.temporaryPasswordExpiresAt;
  if (!expiresAt || new Date(expiresAt).getTime() <= Date.now()) {
    return 'Contraseña temporal vencida';
  }
  return `Pendiente de primer ingreso (vence ${formatDateTime(expiresAt)})`;
}

/** Color del estado en la tabla; el texto lo sigue dando describeStatus. */
function statusTone(admin: AdminAccount): 'ok' | 'warn' | 'danger' {
  if (admin.status === 'SUSPENDED') {
    return 'danger';
  }
  return admin.mustChangePassword ? 'warn' : 'ok';
}

/** Alta de administradores y regeneración de contraseñas temporales (#50). Solo SUPERADMIN. */
export function AdminsPage() {
  const { authFetch } = useAuth();
  const [admins, setAdmins] = useState<AdminAccount[] | null>(null);
  const [listError, setListError] = useState<LoadError | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [regeneratingId, setRegeneratingId] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<ManagedRole>('MODERATOR');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [credential, setCredential] = useState<TemporaryCredential | null>(null);
  const [copied, setCopied] = useState(false);
  // Se incrementa para volver a pedir la lista después de un alta, regeneración o reintento.
  const [listVersion, setListVersion] = useState(0);
  const [loadedVersion, setLoadedVersion] = useState<number | null>(null);

  const loading = loadedVersion !== listVersion;

  useEffect(() => {
    let active = true;
    listAdmins(authFetch)
      .then((list) => {
        if (!active) return;
        setAdmins(list);
        setListError(null);
      })
      .catch((caught: unknown) => {
        if (!active) return;
        // Si ya había tabla cargada, se conserva junto al aviso para reintentar.
        setListError({
          message: adminErrorMessage(caught, 'No se encontró la lista de administradores.'),
          retryable: isRetryableError(caught),
        });
      })
      .finally(() => {
        if (active) setLoadedVersion(listVersion);
      });
    return () => {
      active = false;
    };
  }, [authFetch, listVersion]);

  function reload() {
    setListError(null);
    setActionError(null);
    setListVersion((version) => version + 1);
  }

  function showCredential(next: TemporaryCredential) {
    setCredential(next);
    setCopied(false);
    setActionError(null);
    setListVersion((version) => version + 1);
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      const handle = username.trim();
      showCredential(
        await createAdmin(authFetch, {
          email: email.trim(),
          // El backend exige el @ inicial; se agrega si no lo escribieron.
          username: handle.startsWith('@') ? handle : `@${handle}`,
          displayName: displayName.trim(),
          role,
        }),
      );
      setEmail('');
      setUsername('');
      setDisplayName('');
      setRole('MODERATOR');
    } catch (caught) {
      setFormError(adminErrorMessage(caught, 'No se pudo crear el administrador.'));
    } finally {
      setSaving(false);
    }
  }

  async function handleRegenerate(admin: AdminAccount) {
    setActionError(null);
    setRegeneratingId(admin.id);
    try {
      showCredential(await regenerateTemporaryPassword(authFetch, admin.id));
    } catch (caught) {
      setActionError(adminErrorMessage(caught, 'El administrador ya no existe.'));
    } finally {
      setRegeneratingId(null);
    }
  }

  async function handleCopy(password: string) {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
    } catch {
      // Sin permiso de portapapeles queda a la vista para copiarla a mano.
      setCopied(false);
    }
  }

  return (
    <AppShell>
      <header className="page-header">
        <h1>Gestión de administradores</h1>
        <p className="page-lead">Alta de moderadores y superadmins, y sus contraseñas temporales.</p>
      </header>

      {credential && (
        <section className="card card-credential" aria-labelledby="credential-title">
          <h2 id="credential-title">Contraseña temporal de {credential.admin.email}</h2>
          <p className="credential-row">
            <code className="credential-code">{credential.temporaryPassword}</code>
            <button
              type="button"
              className="button button-ghost button-small"
              onClick={() => void handleCopy(credential.temporaryPassword)}
            >
              {copied ? 'Copiada' : 'Copiar'}
            </button>
          </p>
          <p className="muted">
            Pasásela al nuevo administrador: no se va a volver a mostrar. Vence el{' '}
            {formatDateTime(credential.temporaryPasswordExpiresAt)} y en su primer ingreso va a
            tener que cambiarla.
          </p>
          <div className="form-actions">
            <button type="button" className="button button-primary" onClick={() => setCredential(null)}>
              Listo
            </button>
          </div>
        </section>
      )}

      <section className="card" aria-labelledby="create-title">
        <h2 id="create-title">Nuevo administrador</h2>
        <form className="form-grid" onSubmit={(event) => void handleCreate(event)}>
          <label className="field">
            Email
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={saving}
              required
            />
          </label>
          <label className="field">
            Usuario
            <input
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              disabled={saving}
              placeholder="@usuario"
              required
            />
          </label>
          <label className="field">
            Nombre visible
            <input
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              disabled={saving}
              required
            />
          </label>
          <label className="field">
            Rol
            <select
              value={role}
              onChange={(event) => setRole(event.target.value as ManagedRole)}
              disabled={saving}
            >
              <option value="MODERATOR">{ROLE_LABELS.MODERATOR}</option>
              <option value="SUPERADMIN">{ROLE_LABELS.SUPERADMIN}</option>
            </select>
          </label>
          <button type="submit" className="button button-primary" disabled={saving}>
            {saving ? 'Creando…' : 'Crear administrador'}
          </button>
        </form>
        {formError && <p role="alert" className="notice notice-error">{formError}</p>}
      </section>

      <section className="card" aria-labelledby="list-title">
        <h2 id="list-title">Administradores</h2>
        {actionError && <p role="alert" className="notice notice-error">{actionError}</p>}
        {listError && !loading && (
          <LoadErrorBanner
            message={listError.message}
            retryable={listError.retryable}
            loading={loading}
            onRetry={reload}
          />
        )}
        {admins === null && loading && (
          <p className="state-loading muted" aria-busy="true">
            Cargando administradores…
          </p>
        )}
        {admins && admins.length === 0 && (
          <div className="empty-state">
            <p className="muted">Todavía no hay administradores registrados.</p>
          </div>
        )}
        {admins && admins.length > 0 && (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Nombre</th>
                  <th>Email</th>
                  <th>Usuario</th>
                  <th>Rol</th>
                  <th>Estado</th>
                  <th>
                    <span className="visually-hidden">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {admins.map((admin) => (
                  <tr key={admin.id}>
                    <td>{admin.displayName}</td>
                    <td className="mono">{admin.email}</td>
                    <td className="mono">{admin.username}</td>
                    <td>{ROLE_LABELS[admin.role]}</td>
                    <td>
                      <span className={`status status-${statusTone(admin)}`}>
                        {describeStatus(admin)}
                      </span>
                    </td>
                    <td>
                      {admin.mustChangePassword && (
                        <button
                          type="button"
                          className="button button-ghost button-small"
                          onClick={() => void handleRegenerate(admin)}
                          disabled={regeneratingId === admin.id}
                          aria-label={`Generar nueva contraseña para ${admin.email}`}
                        >
                          {regeneratingId === admin.id ? 'Generando…' : 'Generar nueva contraseña'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AppShell>
  );
}
