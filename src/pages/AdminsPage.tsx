import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  AdminApiError,
  createAdmin,
  listAdmins,
  regenerateTemporaryPassword,
  type AdminAccount,
  type ManagedRole,
  type TemporaryCredential,
} from '../api/adminsClient';
import { useAuth } from '../auth/useAuth';

const ROLE_LABELS: Record<ManagedRole, string> = {
  MODERATOR: 'Moderador',
  SUPERADMIN: 'SuperAdmin',
};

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

function errorMessage(caught: unknown): string {
  return caught instanceof AdminApiError
    ? caught.message
    : 'No se pudo conectar con el servidor. Intentá de nuevo.';
}

/** Alta de administradores y regeneración de contraseñas temporales (#50). Solo SUPERADMIN. */
export function AdminsPage() {
  const { authFetch } = useAuth();
  const [admins, setAdmins] = useState<AdminAccount[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<ManagedRole>('MODERATOR');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [credential, setCredential] = useState<TemporaryCredential | null>(null);
  const [copied, setCopied] = useState(false);
  // Se incrementa para volver a pedir la lista después de un alta o regeneración.
  const [listVersion, setListVersion] = useState(0);

  useEffect(() => {
    let active = true;
    listAdmins(authFetch).then(
      (list) => {
        if (active) {
          setAdmins(list);
          setListError(null);
        }
      },
      (caught: unknown) => {
        if (active) {
          setListError(errorMessage(caught));
        }
      },
    );
    return () => {
      active = false;
    };
  }, [authFetch, listVersion]);

  function showCredential(next: TemporaryCredential) {
    setCredential(next);
    setCopied(false);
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
      setFormError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  async function handleRegenerate(admin: AdminAccount) {
    setListError(null);
    try {
      showCredential(await regenerateTemporaryPassword(authFetch, admin.id));
    } catch (caught) {
      setListError(errorMessage(caught));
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
    <main>
      <p>
        <Link to="/">← Volver al inicio</Link>
      </p>
      <h1>Gestión de administradores</h1>

      {credential && (
        <section aria-labelledby="credential-title">
          <h2 id="credential-title">Contraseña temporal de {credential.admin.email}</h2>
          <p>
            <code>{credential.temporaryPassword}</code>{' '}
            <button type="button" onClick={() => void handleCopy(credential.temporaryPassword)}>
              {copied ? 'Copiada' : 'Copiar'}
            </button>
          </p>
          <p>
            Pasásela al nuevo administrador: no se va a volver a mostrar. Vence el{' '}
            {formatDateTime(credential.temporaryPasswordExpiresAt)} y en su primer ingreso va a
            tener que cambiarla.
          </p>
          <button type="button" onClick={() => setCredential(null)}>
            Listo
          </button>
        </section>
      )}

      <section aria-labelledby="create-title">
        <h2 id="create-title">Nuevo administrador</h2>
        <form onSubmit={(event) => void handleCreate(event)}>
          <label>
            Email
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={saving}
              required
            />
          </label>
          <label>
            Usuario
            <input
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              disabled={saving}
              placeholder="@usuario"
              required
            />
          </label>
          <label>
            Nombre visible
            <input
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              disabled={saving}
              required
            />
          </label>
          <label>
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
          <button type="submit" disabled={saving}>
            {saving ? 'Creando…' : 'Crear administrador'}
          </button>
        </form>
        {formError && <p role="alert">{formError}</p>}
      </section>

      <section aria-labelledby="list-title">
        <h2 id="list-title">Administradores</h2>
        {listError && <p role="alert">{listError}</p>}
        {admins === null && !listError && <p>Cargando…</p>}
        {admins && (
          <table>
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
                  <td>{admin.email}</td>
                  <td>{admin.username}</td>
                  <td>{ROLE_LABELS[admin.role]}</td>
                  <td>{describeStatus(admin)}</td>
                  <td>
                    {admin.mustChangePassword && (
                      <button
                        type="button"
                        onClick={() => void handleRegenerate(admin)}
                        aria-label={`Generar nueva contraseña para ${admin.email}`}
                      >
                        Generar nueva contraseña
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
