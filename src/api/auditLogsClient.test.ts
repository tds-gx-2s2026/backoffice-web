import { afterEach, describe, expect, it, vi } from 'vitest';
import { GatewayConfigError } from './authClient';
import { AdminApiError, listAuditLogs, type AuditLogPage } from './auditLogsClient';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const emptyPage: AuditLogPage = { items: [], page: 0, size: 20, totalElements: 0, totalPages: 0 };

describe('auditLogsClient', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('pide la primera página por la ruta del Gateway y devuelve la respuesta', async () => {
    const page: AuditLogPage = {
      items: [
        {
          id: 42,
          createdAt: '2026-10-17T18:03:11.482Z',
          actorId: '8c0e0000-0000-4000-8000-000000000001',
          actorEmail: 'mod@udesa.edu.ar',
          action: 'BLOQUEO_USUARIO',
          targetUserId: '1f3a0000-0000-4000-8000-000000000002',
          targetUsername: '@ana',
          detail: 'Spam reiterado',
        },
      ],
      page: 0,
      size: 20,
      totalElements: 1,
      totalPages: 1,
    };
    const authFetch = vi.fn().mockResolvedValue(jsonResponse(200, page));

    await expect(listAuditLogs(authFetch, 0)).resolves.toEqual(page);
    expect(authFetch).toHaveBeenCalledWith('http://gateway.test/api/identity/admin/audit-logs?page=0');
  });

  it('pide la página indicada', async () => {
    const authFetch = vi.fn().mockResolvedValue(jsonResponse(200, { ...emptyPage, page: 3 }));

    await listAuditLogs(authFetch, 3);

    expect(authFetch).toHaveBeenCalledWith(expect.stringMatching(/\/api\/identity\/admin\/audit-logs\?page=3$/));
  });

  it('un error del backend se propaga con su status y mensaje', async () => {
    const authFetch = vi.fn().mockResolvedValue(jsonResponse(403, { error: 'Acceso denegado' }));

    await expect(listAuditLogs(authFetch, 0)).rejects.toMatchObject(new AdminApiError(403, 'Acceso denegado'));
  });

  it('un error sin cuerpo JSON usa un mensaje propio y conserva el status', async () => {
    const authFetch = vi.fn().mockResolvedValue(new Response('Bad Gateway', { status: 502 }));

    const caught = await listAuditLogs(authFetch, 0).catch((error: unknown) => error);

    expect(caught).toBeInstanceOf(AdminApiError);
    expect(caught).toMatchObject({ status: 502, message: 'No se pudo cargar el registro de auditoría' });
  });

  it('con la entrada pública mal configurada rechaza sin llamar al backend', async () => {
    vi.stubEnv('VITE_GATEWAY_URL', '');
    const authFetch = vi.fn();

    await expect(listAuditLogs(authFetch, 0)).rejects.toBeInstanceOf(GatewayConfigError);
    expect(authFetch).not.toHaveBeenCalled();
  });
});
