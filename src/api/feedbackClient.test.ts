import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminApiError } from './adminUsersClient';
import { listFeedback, markFeedbackRead, resolveFeedback } from './feedbackClient';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('feedbackClient', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_GATEWAY_URL', 'https://gw.test/api');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('listFeedback pide la bandeja filtrada y paginada al Gateway', async () => {
    const page = { items: [], page: 1, size: 20, totalElements: 20, totalPages: 1 };
    const authFetch = vi.fn().mockResolvedValue(jsonResponse(200, page));

    await expect(listFeedback(authFetch, 'RESOLVED', 1)).resolves.toEqual(page);

    expect(authFetch).toHaveBeenCalledWith('https://gw.test/api/identity/admin/feedback?status=RESOLVED&page=1', {});
  });

  it('markFeedbackRead hace POST y devuelve el mensaje actualizado', async () => {
    const authFetch = vi.fn().mockResolvedValue(jsonResponse(200, { id: 'f1', status: 'READ' }));

    await expect(markFeedbackRead(authFetch, 'f1')).resolves.toEqual({ id: 'f1', status: 'READ' });

    expect(authFetch).toHaveBeenCalledWith('https://gw.test/api/identity/admin/feedback/f1/read', { method: 'POST' });
  });

  it('resolveFeedback hace POST a la resolución', async () => {
    const authFetch = vi.fn().mockResolvedValue(jsonResponse(200, { id: 'f/1', status: 'RESOLVED' }));

    await resolveFeedback(authFetch, 'f/1');

    expect(authFetch).toHaveBeenCalledWith('https://gw.test/api/identity/admin/feedback/f%2F1/resolve', {
      method: 'POST',
    });
  });

  it('un error se propaga como AdminApiError con el error de Identity o un mensaje genérico', async () => {
    const conflict = vi.fn().mockResolvedValue(jsonResponse(409, { error: 'El reporte ya está resuelto' }));
    const error = await resolveFeedback(conflict, 'f1').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AdminApiError);
    expect(error).toMatchObject({ status: 409, message: 'El reporte ya está resuelto' });

    const empty = vi.fn().mockResolvedValue(new Response('boom', { status: 500 }));
    await expect(markFeedbackRead(empty, 'f1')).rejects.toMatchObject({
      status: 500,
      message: 'No se pudo completar la acción',
    });
  });
});
