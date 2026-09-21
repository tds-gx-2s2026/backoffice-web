import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminLoginError, adminLogin, logout } from './authClient';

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
