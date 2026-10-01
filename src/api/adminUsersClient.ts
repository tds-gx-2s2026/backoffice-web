import { identityBase } from './authClient';

export type ExportableStatus = 'ACTIVE' | 'SUSPENDED';

export interface ExportUsersFilters {
  /** Texto parcial sobre email o handle; vacío no filtra. */
  query?: string;
  /** Vacío exporta activas y suspendidas. Las eliminadas nunca se exportan. */
  status?: ExportableStatus | '';
}

export class ExportUsersError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ExportUsersError';
    this.status = status;
  }
}

/**
 * Exportación CSV de usuarios (#57/#170). Exclusiva de SUPERADMIN: el Gateway y
 * Identity devuelven 403 a cualquier otro rol, así que el error se propaga con
 * su status para que la pantalla lo explique.
 */
export async function exportUsersCsv(accessToken: string, filters: ExportUsersFilters): Promise<Blob> {
  const params = new URLSearchParams();
  const query = filters.query?.trim();
  if (query) params.set('q', query);
  if (filters.status) params.set('status', filters.status);
  const search = params.toString();

  const response = await fetch(`${identityBase()}/admin/users/export${search ? `?${search}` : ''}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!response.ok) {
    const body: { error?: string } = await response.json().catch(() => ({}));
    throw new ExportUsersError(response.status, body.error ?? 'No se pudo exportar');
  }

  return response.blob();
}
