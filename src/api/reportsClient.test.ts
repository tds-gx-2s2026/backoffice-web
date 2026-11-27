import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminApiError } from './adminUsersClient';
import { dismissReport, listReportCases, resolveReportCase } from './reportsClient';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('reportsClient', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_GATEWAY_URL', 'https://gw.test/api');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('listReportCases pide la página al Gateway y devuelve el JSON', async () => {
    const page = { items: [], page: 2, hasNext: false };
    const authFetch = vi.fn().mockResolvedValue(jsonResponse(200, page));

    await expect(listReportCases(authFetch, 2)).resolves.toEqual(page);

    expect(authFetch).toHaveBeenCalledWith('https://gw.test/api/social/admin/reports/cases?page=2', {});
  });

  it('dismissReport hace POST al descarte de la denuncia', async () => {
    const authFetch = vi.fn().mockResolvedValue(jsonResponse(200, { id: 'r1' }));

    await expect(dismissReport(authFetch, 'r1')).resolves.toBeUndefined();

    expect(authFetch).toHaveBeenCalledWith('https://gw.test/api/social/admin/reports/r1/dismiss', {
      method: 'POST',
    });
  });

  it('resolveReportCase hace POST a la resolución del caso', async () => {
    const authFetch = vi.fn().mockResolvedValue(jsonResponse(200, { reportedId: 'u1', resolvedCount: 3 }));

    await expect(resolveReportCase(authFetch, 'u1')).resolves.toBeUndefined();

    expect(authFetch).toHaveBeenCalledWith('https://gw.test/api/social/admin/reports/cases/u1/resolve', {
      method: 'POST',
    });
  });

  it('convierte detail en inglés o 422 de FastAPI en mensajes legibles en español', async () => {
    const english = vi.fn().mockResolvedValue(jsonResponse(409, { detail: 'Report already closed' }));
    const conflict = await dismissReport(english, 'r1').catch((e: unknown) => e);
    expect(conflict).toBeInstanceOf(AdminApiError);
    expect(conflict).toMatchObject({
      status: 409,
      message: 'La acción no se puede completar porque el estado cambió. Actualizá e intentá de nuevo.',
    });

    const unprocessable = vi.fn().mockResolvedValue(
      jsonResponse(422, {
        detail: [
          {
            type: 'string_pattern_mismatch',
            loc: ['body', 'reason'],
            msg: "String should match pattern '^[a-z]+$'",
          },
        ],
      }),
    );
    const validation = await resolveReportCase(unprocessable, 'u1').catch((e: unknown) => e);
    expect(validation).toBeInstanceOf(AdminApiError);
    expect(validation).toMatchObject({
      status: 422,
      message: 'Los datos enviados no son válidos. Revisá e intentá de nuevo.',
    });

    const validationString = vi
      .fn()
      .mockResolvedValue(jsonResponse(422, { detail: 'Value error, regex ^[a-z]+$' }));
    await expect(resolveReportCase(validationString, 'u1')).rejects.toMatchObject({
      status: 422,
      message: 'Los datos enviados no son válidos. Revisá e intentá de nuevo.',
    });
  });

  it('conserva mensajes del backend en español, prefiere error sobre detail y traduce sin cuerpo', async () => {
    const withError = vi.fn().mockResolvedValue(jsonResponse(403, { error: 'Prohibido', detail: 'x' }));
    await expect(listReportCases(withError, 0)).rejects.toMatchObject({ status: 403, message: 'Prohibido' });

    const spanishDetail = vi
      .fn()
      .mockResolvedValue(jsonResponse(409, { detail: 'La denuncia ya fue cerrada' }));
    await expect(dismissReport(spanishDetail, 'r1')).rejects.toMatchObject({
      status: 409,
      message: 'La denuncia ya fue cerrada',
    });

    const empty = vi.fn().mockResolvedValue(new Response('boom', { status: 500 }));
    await expect(resolveReportCase(empty, 'u1')).rejects.toMatchObject({
      status: 500,
      message: 'El servidor no está disponible en este momento. Intentá de nuevo en unos minutos.',
    });
  });
});
