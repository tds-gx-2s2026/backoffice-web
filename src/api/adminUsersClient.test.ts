import { afterEach, describe, expect, it, vi } from 'vitest';
import { ExportUsersError, exportUsersCsv } from './adminUsersClient';

function csvResponse(body: string): Response {
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/csv;charset=UTF-8' } });
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('exportUsersCsv', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('pide el CSV al Gateway con el Bearer y los filtros', async () => {
    const fetchMock = vi.fn().mockResolvedValue(csvResponse('"ID"\r\n'));
    vi.stubGlobal('fetch', fetchMock);

    const blob = await exportUsersCsv('access-jwt', { query: '  ana  ', status: 'SUSPENDED' });

    expect(await blob.text()).toBe('"ID"\r\n');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://gateway.test/api/identity/admin/users/export?q=ana&status=SUSPENDED',
      { headers: { Authorization: 'Bearer access-jwt' } },
    );
  });

  it('omite los filtros vacíos', async () => {
    const fetchMock = vi.fn().mockResolvedValue(csvResponse(''));
    vi.stubGlobal('fetch', fetchMock);

    await exportUsersCsv('access-jwt', { query: '   ', status: '' });

    expect(fetchMock).toHaveBeenCalledWith(
      'http://gateway.test/api/identity/admin/users/export',
      expect.anything(),
    );
  });

  it('codifica el texto del filtro', async () => {
    const fetchMock = vi.fn().mockResolvedValue(csvResponse(''));
    vi.stubGlobal('fetch', fetchMock);

    await exportUsersCsv('access-jwt', { query: 'a&b @c' });

    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://gateway.test/api/identity/admin/users/export?q=a%26b+%40c',
    );
  });

  it.each([
    [403, 'La exportación es exclusiva de superadmin'],
    [400, 'Filtro de exportación inválido'],
    [401, 'Invalid or expired access token'],
  ])('%s lanza ExportUsersError con el status y el mensaje del backend', async (status, error) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(status, { error })));

    await expect(exportUsersCsv('access-jwt', {})).rejects.toMatchObject(
      new ExportUsersError(status, error),
    );
  });

  it('un error sin cuerpo JSON conserva el status', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>', { status: 502 })));

    await expect(exportUsersCsv('access-jwt', {})).rejects.toMatchObject({ status: 502 });
  });
});
