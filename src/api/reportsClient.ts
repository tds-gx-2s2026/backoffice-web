import { sanitizeApiErrorMessage } from '../utils/readableApiError';
import { AdminApiError, type AuthFetch } from './adminUsersClient';
import { resolveSocialBase } from './gatewayBase';

export type ReportReason = 'SPAM' | 'HARASSMENT' | 'INAPPROPRIATE_CONTENT' | 'IMPERSONATION';

export const REASON_LABELS: Record<ReportReason, string> = {
  SPAM: 'Spam',
  HARASSMENT: 'Acoso',
  INAPPROPRIATE_CONTENT: 'Contenido inapropiado',
  IMPERSONATION: 'Suplantación de identidad',
};

/** Una denuncia individual dentro de un caso (espejo de social-service). */
export interface CaseReport {
  id: string;
  reporterId: string;
  reason: ReportReason;
  createdAt: string;
}

/** Denuncias abiertas agrupadas por usuario denunciado (#166). */
export interface ReportCase {
  reportedId: string;
  reporterCount: number;
  reportCount: number;
  reasons: Partial<Record<ReportReason, number>>;
  lastReportedAt: string;
  reports: CaseReport[];
}

export interface ReportCasePage {
  items: ReportCase[];
  page: number;
  hasNext: boolean;
}

function socialBase(): string {
  // Se resuelve en cada llamada por la misma razón que identityBase(): así
  // vi.stubEnv puede reconfigurar el env por test y Vite inlinea las
  // propiedades explícitas.
  return resolveSocialBase({
    VITE_GATEWAY_URL: import.meta.env.VITE_GATEWAY_URL,
    VITE_SOCIAL_BASE_URL: import.meta.env.VITE_SOCIAL_BASE_URL,
  });
}

async function request(authFetch: AuthFetch, path: string, init: RequestInit = {}): Promise<Response> {
  const response = await authFetch(`${socialBase()}/admin/reports${path}`, init);

  if (!response.ok) {
    // El Gateway responde `error`; FastAPI (social-service) responde `detail`
    // (en un 422 puede ser un array de validación de Pydantic).
    const body: { error?: unknown; detail?: unknown } = await response.json().catch(() => ({}));
    const raw = body.error ?? (response.status === 422 ? undefined : body.detail);
    throw new AdminApiError(response.status, sanitizeApiErrorMessage(response.status, raw));
  }

  return response;
}

export async function listReportCases(authFetch: AuthFetch, page: number): Promise<ReportCasePage> {
  const response = await request(authFetch, `/cases?page=${page}`);
  return response.json() as Promise<ReportCasePage>;
}

/** Descarta una denuncia individual. El cuerpo de la respuesta no se usa. */
export async function dismissReport(authFetch: AuthFetch, reportId: string): Promise<void> {
  await request(authFetch, `/${encodeURIComponent(reportId)}/dismiss`, { method: 'POST' });
}

/** Resuelve todas las denuncias abiertas de un usuario. El cuerpo no se usa. */
export async function resolveReportCase(authFetch: AuthFetch, userId: string): Promise<void> {
  await request(authFetch, `/cases/${encodeURIComponent(userId)}/resolve`, { method: 'POST' });
}
