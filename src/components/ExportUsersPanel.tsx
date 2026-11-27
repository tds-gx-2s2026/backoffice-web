import { useState, type FormEvent } from 'react';
import { GatewayConfigError } from '../api/authClient';
import { ExportUsersError, exportUsersCsv, type ExportableStatus } from '../api/adminUsersClient';
import { useAuth } from '../auth/useAuth';
import { downloadFile } from '../utils/downloadFile';

// Mismo tope que valida Identity (largo máximo de un email).
const MAX_QUERY_LENGTH = 320;

function errorMessage(error: unknown): string {
  if (error instanceof GatewayConfigError) {
    return 'El Backoffice no tiene configurada la conexión con el Gateway.';
  }
  if (error instanceof ExportUsersError) {
    if (error.status === 403) return 'Solo un superadmin puede exportar usuarios.';
    if (error.status === 401) return 'Tu sesión expiró. Volvé a iniciar sesión.';
    if (error.status === 400) return 'Revisá los filtros e intentá de nuevo.';
  }
  return 'No se pudo generar el CSV. Intentá de nuevo en unos minutos.';
}

/**
 * Exportación CSV de usuarios (#57/#170). La pantalla solo se muestra a
 * SUPERADMIN, pero la autorización real la hacen el Gateway e Identity: si el
 * rol cambió, el 403 se explica en vez de fallar en silencio.
 */
export function ExportUsersPanel() {
  const { authFetch } = useAuth();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<ExportableStatus | ''>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const csv = await exportUsersCsv(authFetch, { query: query.trim(), status });
      downloadFile(csv, 'usuarios.csv');
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="card" aria-labelledby="export-users-title">
      <h2 id="export-users-title">Exportar usuarios</h2>
      <p className="muted">
        Descargá un CSV con ID, handle, email, estado y fecha de registro. Las cuentas eliminadas no
        se incluyen.
      </p>
      <form className="form-row" onSubmit={handleSubmit}>
        <label className="field field-grow">
          Email o handle
          <input
            type="search"
            value={query}
            maxLength={MAX_QUERY_LENGTH}
            placeholder="Todos"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <label className="field">
          Estado
          <select value={status} onChange={(event) => setStatus(event.target.value as ExportableStatus | '')}>
            <option value="">Activos y suspendidos</option>
            <option value="ACTIVE">Activos</option>
            <option value="SUSPENDED">Suspendidos</option>
          </select>
        </label>
        <button type="submit" className="button button-primary" disabled={loading}>
          {loading ? 'Generando…' : 'Descargar CSV'}
        </button>
      </form>
      {error && <p role="alert" className="notice notice-error">{error}</p>}
    </section>
  );
}
