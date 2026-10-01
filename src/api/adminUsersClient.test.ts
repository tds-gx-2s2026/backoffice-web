import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AdminApiError,
  ExportUsersError,
  exportUsersCsv,
  lookupUser,
  reactivateUser,
  suspendUser,
  type AdminUser,
} from './adminUsersClient';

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

const USER_ID = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';

const activeUser: AdminUser = {
  id: USER_ID,
  username: '@ana',
  email: 'ana@udesa.edu.ar',
  displayName: 'Ana',
  role: 'USER',
  status: 'ACTIVE',
  suspensionReason: null,
  suspendedAt: null,
  suspendedBy: null,
};

describe('lookupUser', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('busca por la query exacta, con el token del admin, bajo /admin/users/lookup del Gateway', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, activeUser));
    vi.stubGlobal('fetch', fetchMock);

    const user = await lookupUser('access-jwt', '@ana');

    expect(user).toEqual(activeUser);
    expect(fetchMock).toHaveBeenCalledWith(
      'http://gateway.test/api/identity/admin/users/lookup?q=%40ana',
      expect.objectContaining({ headers: { Authorization: 'Bearer access-jwt' } }),
    );
  });

  it('404 lanza AdminApiError con el status y el mensaje del backend', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse(404, { error: 'Usuario no encontrado' })),
    );

    await expect(lookupUser('access-jwt', 'nadie@udesa.edu.ar')).rejects.toMatchObject(
      new AdminApiError(404, 'Usuario no encontrado'),
    );
  });

  it('sin cuerpo JSON en el error usa un mensaje genérico', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('oops', { status: 502 })));

    await expect(lookupUser('access-jwt', '@ana')).rejects.toMatchObject({
      status: 502,
      message: 'No se pudo completar la acción',
    });
  });
});

describe('suspendUser', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('manda el motivo en el body y devuelve la cuenta suspendida', async () => {
    const suspended: AdminUser = {
      ...activeUser,
      status: 'SUSPENDED',
      suspensionReason: 'Spam reiterado',
      suspendedAt: '2026-09-27T20:00:00Z',
      suspendedBy: 'admin-id',
    };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, suspended));
    vi.stubGlobal('fetch', fetchMock);

    const user = await suspendUser('access-jwt', USER_ID, 'Spam reiterado');

    expect(user.status).toBe('SUSPENDED');
    expect(fetchMock).toHaveBeenCalledWith(
      `http://gateway.test/api/identity/admin/users/${USER_ID}/suspend`,
      {
        method: 'POST',
        headers: { Authorization: 'Bearer access-jwt', 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Spam reiterado' }),
      },
    );
  });

  it('403 lanza AdminApiError distinguible del resto', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(403, { error: 'No podés actuar sobre otro administrador' }),
      ),
    );

    await expect(suspendUser('access-jwt', USER_ID, 'motivo')).rejects.toMatchObject(
      new AdminApiError(403, 'No podés actuar sobre otro administrador'),
    );
  });
});

describe('reactivateUser', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('hace POST a /reactivate sin body', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, activeUser));
    vi.stubGlobal('fetch', fetchMock);

    await reactivateUser('access-jwt', USER_ID);

    expect(fetchMock).toHaveBeenCalledWith(
      `http://gateway.test/api/identity/admin/users/${USER_ID}/reactivate`,
      { method: 'POST', headers: { Authorization: 'Bearer access-jwt' } },
    );
  });

  it('409 lanza AdminApiError con el mensaje del backend', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse(409, { error: 'La cuenta no está suspendida' })),
    );

    await expect(reactivateUser('access-jwt', USER_ID)).rejects.toMatchObject(
      new AdminApiError(409, 'La cuenta no está suspendida'),
    );
  });
});
