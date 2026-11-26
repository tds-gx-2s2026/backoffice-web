import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AdminApiError,
  ExportUsersError,
  exportUsersCsv,
  getUserDetail,
  lookupUser,
  reactivateUser,
  searchUsers,
  suspendUser,
  type AdminUser,
  type AdminUserDetail,
  type AdminUserPage,
  type AuthFetch,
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

// El Bearer y la renovación ante un 401 los pone authFetch (AuthProvider): acá
// solo importa a qué URL pide el cliente y con qué request.
function authFetchResolving(response: Response) {
  return vi.fn<AuthFetch>().mockResolvedValue(response);
}

describe('lookupUser', () => {
  it('busca por la query exacta bajo /admin/users/lookup del Gateway', async () => {
    const authFetch = authFetchResolving(jsonResponse(200, activeUser));

    const user = await lookupUser(authFetch, '@ana');

    expect(user).toEqual(activeUser);
    expect(authFetch).toHaveBeenCalledWith(
      'http://gateway.test/api/identity/admin/users/lookup?q=%40ana',
      {},
    );
  });

  it('404 lanza AdminApiError con el status y el mensaje del backend', async () => {
    const authFetch = authFetchResolving(jsonResponse(404, { error: 'Usuario no encontrado' }));

    await expect(lookupUser(authFetch, 'nadie@udesa.edu.ar')).rejects.toMatchObject(
      new AdminApiError(404, 'Usuario no encontrado'),
    );
  });

  it('sin cuerpo JSON en el error usa un mensaje genérico', async () => {
    const authFetch = authFetchResolving(new Response('oops', { status: 502 }));

    await expect(lookupUser(authFetch, '@ana')).rejects.toMatchObject({
      status: 502,
      message: 'No se pudo completar la acción',
    });
  });
});

describe('searchUsers', () => {
  const page: AdminUserPage = {
    items: [
      {
        id: USER_ID,
        username: '@ana',
        email: 'ana@udesa.edu.ar',
        displayName: 'Ana',
        role: 'USER',
        status: 'ACTIVE',
        createdAt: '2026-08-13T15:04:05Z',
        lastLoginAt: '2026-11-20T18:30:00Z',
      },
    ],
    page: 1,
    size: 20,
    totalElements: 21,
    totalPages: 2,
  };

  it('busca con el texto recortado y la página bajo /admin/users del Gateway', async () => {
    const authFetch = authFetchResolving(jsonResponse(200, page));

    const result = await searchUsers(authFetch, { query: '  a&b @c ', page: 1 });

    expect(result).toEqual(page);
    expect(authFetch).toHaveBeenCalledWith(
      'http://gateway.test/api/identity/admin/users?q=a%26b+%40c&page=1',
      {},
    );
  });

  it('sin texto pide solo la página', async () => {
    const authFetch = authFetchResolving(jsonResponse(200, page));

    await searchUsers(authFetch, { query: '   ', page: 0 });

    expect(authFetch).toHaveBeenCalledWith('http://gateway.test/api/identity/admin/users?page=0', {});
  });

  it('400 lanza AdminApiError con el mensaje del backend', async () => {
    const authFetch = authFetchResolving(jsonResponse(400, { error: 'Búsqueda de usuarios inválida' }));

    await expect(searchUsers(authFetch, { query: '', page: -1 })).rejects.toMatchObject(
      new AdminApiError(400, 'Búsqueda de usuarios inválida'),
    );
  });
});

describe('getUserDetail', () => {
  it('pide el detalle con contadores por id', async () => {
    const detail: AdminUserDetail = {
      ...activeUser,
      createdAt: '2026-08-13T15:04:05Z',
      followersCount: 7,
      postsCount: null,
    };
    const authFetch = authFetchResolving(jsonResponse(200, detail));

    await expect(getUserDetail(authFetch, USER_ID)).resolves.toEqual(detail);
    expect(authFetch).toHaveBeenCalledWith(`http://gateway.test/api/identity/admin/users/${USER_ID}`, {});
  });

  it('404 lanza AdminApiError con el status y el mensaje del backend', async () => {
    const authFetch = authFetchResolving(jsonResponse(404, { error: 'Usuario no encontrado' }));

    await expect(getUserDetail(authFetch, USER_ID)).rejects.toMatchObject(
      new AdminApiError(404, 'Usuario no encontrado'),
    );
  });

  it('sin cuerpo JSON en el error usa un mensaje genérico', async () => {
    const authFetch = authFetchResolving(new Response('oops', { status: 502 }));

    await expect(getUserDetail(authFetch, USER_ID)).rejects.toMatchObject({
      status: 502,
      message: 'No se pudo completar la acción',
    });
  });
});

describe('suspendUser', () => {
  it('manda el motivo en el body y devuelve la cuenta suspendida', async () => {
    const suspended: AdminUser = {
      ...activeUser,
      status: 'SUSPENDED',
      suspensionReason: 'Spam reiterado',
      suspendedAt: '2026-09-27T20:00:00Z',
      suspendedBy: 'admin-id',
    };
    const authFetch = authFetchResolving(jsonResponse(200, suspended));

    const user = await suspendUser(authFetch, USER_ID, 'Spam reiterado');

    expect(user.status).toBe('SUSPENDED');
    expect(authFetch).toHaveBeenCalledWith(
      `http://gateway.test/api/identity/admin/users/${USER_ID}/suspend`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Spam reiterado' }),
      },
    );
  });

  it('403 lanza AdminApiError distinguible del resto', async () => {
    const authFetch = authFetchResolving(
      jsonResponse(403, { error: 'No podés actuar sobre otro administrador' }),
    );

    await expect(suspendUser(authFetch, USER_ID, 'motivo')).rejects.toMatchObject(
      new AdminApiError(403, 'No podés actuar sobre otro administrador'),
    );
  });
});

describe('reactivateUser', () => {
  it('hace POST a /reactivate sin body', async () => {
    const authFetch = authFetchResolving(jsonResponse(200, activeUser));

    await reactivateUser(authFetch, USER_ID);

    expect(authFetch).toHaveBeenCalledWith(
      `http://gateway.test/api/identity/admin/users/${USER_ID}/reactivate`,
      { method: 'POST' },
    );
  });

  it('409 lanza AdminApiError con el mensaje del backend', async () => {
    const authFetch = authFetchResolving(jsonResponse(409, { error: 'La cuenta no está suspendida' }));

    await expect(reactivateUser(authFetch, USER_ID)).rejects.toMatchObject(
      new AdminApiError(409, 'La cuenta no está suspendida'),
    );
  });
});
