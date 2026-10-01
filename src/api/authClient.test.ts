import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AdminLoginError,
  SessionRefreshError,
  adminLogin,
  changeTemporaryPassword,
  logout,
  refreshTokens,
} from './authClient';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('adminLogin', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('devuelve el par de tokens cuando el login es exitoso', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(200, {
        accessToken: 'access-jwt',
        refreshToken: 'refresh-tok',
        tokenType: 'Bearer',
        expiresIn: 900,
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const pair = await adminLogin('mod@udesa.edu.ar', 'Password123');

    expect(pair.accessToken).toBe('access-jwt');
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/auth/admin/login'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ identifier: 'mod@udesa.edu.ar', password: 'Password123' }),
      }),
    );
  });

  it('401 lanza AdminLoginError con el mensaje del backend', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse(401, { error: 'Credenciales inválidas' })),
    );

    await expect(adminLogin('mod@udesa.edu.ar', 'mala')).rejects.toMatchObject(
      new AdminLoginError(401, 'Credenciales inválidas'),
    );
  });

  it('403 lanza AdminLoginError distinguible del 401', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(403, { error: 'Acceso restringido a administradores' }),
      ),
    );

    await expect(adminLogin('ana@udesa.edu.ar', 'Password123')).rejects.toMatchObject(
      new AdminLoginError(403, 'Acceso restringido a administradores'),
    );
  });

  it('423 (cuenta bloqueada) lanza AdminLoginError con status 423 y lockedUntil', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(423, {
          error: 'Cuenta bloqueada temporalmente. Reintentá en 30 minutos.',
          lockedUntil: '2026-09-21T13:00:00Z',
        }),
      ),
    );

    await expect(adminLogin('mod@udesa.edu.ar', 'mala')).rejects.toMatchObject({
      status: 423,
      message: 'Cuenta bloqueada temporalmente. Reintentá en 30 minutos.',
      lockedUntil: '2026-09-21T13:00:00Z',
    });
  });

  it('423 sin lockedUntil en el body no rompe (queda undefined)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse(423, { error: 'Cuenta bloqueada.' })),
    );

    await expect(adminLogin('mod@udesa.edu.ar', 'mala')).rejects.toMatchObject({
      status: 423,
      lockedUntil: undefined,
    });
  });
});

describe('logout', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('llama a /auth/logout con el bearer token', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    await logout('access-jwt');

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/auth/logout'),
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer access-jwt' }),
      }),
    );
  });
});

describe('refreshTokens', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('manda el refresh token y devuelve el par nuevo', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(200, {
        accessToken: 'access-2',
        refreshToken: 'refresh-2',
        tokenType: 'Bearer',
        expiresIn: 900,
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const pair = await refreshTokens('refresh-1');

    expect(pair.refreshToken).toBe('refresh-2');
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/auth/refresh'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ refreshToken: 'refresh-1' }),
      }),
    );
  });

  it('un rechazo del servidor lanza SessionRefreshError con el status', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 403 })));

    await expect(refreshTokens('refresh-1')).rejects.toMatchObject(new SessionRefreshError(403));
  });

  it('una falla de red se propaga tal cual, no como rechazo', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    await expect(refreshTokens('refresh-1')).rejects.toBeInstanceOf(TypeError);
  });
});

describe('contraseña temporal (#50)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('el 403 de cambio obligatorio expone el code', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(403, {
          code: 'PASSWORD_CHANGE_REQUIRED',
          error: 'Tenés que cambiar la contraseña temporal antes de ingresar.',
        }),
      ),
    );

    await expect(adminLogin('mod@udesa.edu.ar', 'Temporal1234abcd')).rejects.toMatchObject({
      status: 403,
      code: 'PASSWORD_CHANGE_REQUIRED',
    });
  });

  it('changeTemporaryPassword manda temporal y nueva a first-password', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(200, { accessToken: 'a', refreshToken: 'r', tokenType: 'Bearer', expiresIn: 900 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await changeTemporaryPassword('mod@udesa.edu.ar', 'Temporal1234abcd', 'NuevaClave123', 'NuevaClave123');

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/auth/admin/first-password'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          identifier: 'mod@udesa.edu.ar',
          temporaryPassword: 'Temporal1234abcd',
          newPassword: 'NuevaClave123',
          confirmNewPassword: 'NuevaClave123',
        }),
      }),
    );
  });
});
