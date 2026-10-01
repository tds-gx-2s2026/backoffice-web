import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as authClient from '../api/authClient';
import { AuthProvider } from './AuthProvider';
import { useAuth } from './useAuth';

function fakeJwt(payload: Record<string, unknown>): string {
  const base64Url = (input: string) =>
    btoa(input).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${base64Url(JSON.stringify({ alg: 'HS256' }))}.${base64Url(JSON.stringify(payload))}.sig`;
}

describe('AuthProvider / useAuth', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('arranca sin sesión', () => {
    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });

    expect(result.current.session).toBeNull();
  });

  it('login exitoso guarda el token y el rol decodificado en memoria', async () => {
    vi.spyOn(authClient, 'adminLogin').mockResolvedValue({
      accessToken: fakeJwt({ sub: 'user-1', role: 'MODERATOR', sid: 'sess-1' }),
      refreshToken: 'refresh-tok',
      tokenType: 'Bearer',
      expiresIn: 900,
    });

    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });

    await act(async () => {
      await result.current.login('mod@udesa.edu.ar', 'Password123');
    });

    expect(result.current.session?.claims.role).toBe('MODERATOR');
    expect(result.current.session?.accessToken).toBeDefined();
  });

  it('login fallido no crea sesión y propaga el error', async () => {
    const error = new authClient.AdminLoginError(401, 'Credenciales inválidas');
    vi.spyOn(authClient, 'adminLogin').mockRejectedValue(error);

    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });

    await expect(
      act(async () => {
        await result.current.login('mod@udesa.edu.ar', 'mala');
      }),
    ).rejects.toBe(error);
    expect(result.current.session).toBeNull();
  });

  it('logout llama al backend con el access token y limpia la sesión', async () => {
    vi.spyOn(authClient, 'adminLogin').mockResolvedValue({
      accessToken: fakeJwt({ sub: 'user-1', role: 'SUPERADMIN', sid: 'sess-1' }),
      refreshToken: 'refresh-tok',
      tokenType: 'Bearer',
      expiresIn: 900,
    });
    const logoutSpy = vi.spyOn(authClient, 'logout').mockResolvedValue(undefined);

    const { result } = renderHook(() => useAuth(), { wrapper: AuthProvider });
    await act(async () => {
      await result.current.login('super@udesa.edu.ar', 'Password123');
    });

    await act(async () => {
      await result.current.logout();
    });

    expect(logoutSpy).toHaveBeenCalledWith(expect.stringContaining('.'));
    await waitFor(() => expect(result.current.session).toBeNull());
  });
});

describe('AuthProvider: renovación de sesión', () => {
  const pair = (n: number, expiresIn = 900): authClient.TokenPair => ({
    accessToken: fakeJwt({ sub: 'u1', role: 'MODERATOR', sid: 's1', n }),
    refreshToken: `refresh-${n}`,
    tokenType: 'Bearer',
    expiresIn,
  });

  async function loggedIn(expiresIn = 900) {
    vi.spyOn(authClient, 'adminLogin').mockResolvedValue(pair(1, expiresIn));
    const hook = renderHook(() => useAuth(), { wrapper: AuthProvider });
    await act(async () => {
      await hook.result.current.login('mod@udesa.edu.ar', 'Password123');
    });
    return hook;
  }

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renueva sola antes de que venza el access token', async () => {
    // expiresIn 60s = dentro del margen de 1 minuto: se renueva enseguida.
    const refreshSpy = vi.spyOn(authClient, 'refreshTokens').mockResolvedValue(pair(2));
    const { result } = await loggedIn(60);

    await waitFor(() => expect(result.current.session?.refreshToken).toBe('refresh-2'));
    expect(refreshSpy).toHaveBeenCalledOnce();
    expect(refreshSpy).toHaveBeenCalledWith('refresh-1');
  });

  it('si el servidor rechaza la renovación, la sesión termina como expirada', async () => {
    vi.spyOn(authClient, 'refreshTokens').mockRejectedValue(new authClient.SessionRefreshError(401));
    const { result } = await loggedIn(60);

    await waitFor(() => expect(result.current.session).toBeNull());
    expect(result.current.endReason).toBe('expired');
  });

  it('un 403 al renovar termina la sesión como suspendida', async () => {
    vi.spyOn(authClient, 'refreshTokens').mockRejectedValue(new authClient.SessionRefreshError(403));
    const { result } = await loggedIn(60);

    await waitFor(() => expect(result.current.endReason).toBe('suspended'));
    expect(result.current.session).toBeNull();
  });

  it('sin red la sesión no se pierde', async () => {
    const refreshSpy = vi
      .spyOn(authClient, 'refreshTokens')
      .mockRejectedValue(new TypeError('Failed to fetch'));
    const { result } = await loggedIn(60);

    await waitFor(() => expect(refreshSpy).toHaveBeenCalled());
    expect(result.current.session?.refreshToken).toBe('refresh-1');
    expect(result.current.endReason).toBeNull();
  });

  it('authFetch ante un 401 renueva una vez y reintenta con el token nuevo', async () => {
    vi.spyOn(authClient, 'refreshTokens').mockResolvedValue(pair(2));
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const { result } = await loggedIn();

    let response!: Response;
    await act(async () => {
      response = await result.current.authFetch('https://api.example/x');
    });

    expect(response.status).toBe(200);
    const sentTokens = fetchMock.mock.calls.map(
      ([, init]) => (init as RequestInit).headers instanceof Headers
        ? ((init as RequestInit).headers as Headers).get('Authorization')
        : null,
    );
    expect(sentTokens).toEqual([`Bearer ${pair(1).accessToken}`, `Bearer ${pair(2).accessToken}`]);
  });

  it('dos 401 simultáneos disparan un solo refresh', async () => {
    const refreshSpy = vi.spyOn(authClient, 'refreshTokens').mockResolvedValue(pair(2));
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((_url: string, init: RequestInit) =>
        Promise.resolve(
          new Response(null, {
            status: (init.headers as Headers).get('Authorization')?.includes(pair(2).accessToken)
              ? 200
              : 401,
          }),
        ),
      ),
    );
    const { result } = await loggedIn();

    await act(async () => {
      await Promise.all([
        result.current.authFetch('https://api.example/a'),
        result.current.authFetch('https://api.example/b'),
      ]);
    });

    expect(refreshSpy).toHaveBeenCalledOnce();
  });

  it('un 401 después de renovar termina la sesión sin volver a renovar', async () => {
    const refreshSpy = vi.spyOn(authClient, 'refreshTokens').mockResolvedValue(pair(2));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 401 })));
    const { result } = await loggedIn();

    await act(async () => {
      await result.current.authFetch('https://api.example/x');
    });

    expect(refreshSpy).toHaveBeenCalledOnce();
    expect(result.current.session).toBeNull();
    expect(result.current.endReason).toBe('expired');
  });

  it('un logout durante la renovación no resucita la sesión', async () => {
    let resolveRefresh: (value: authClient.TokenPair) => void = () => {};
    vi.spyOn(authClient, 'refreshTokens').mockReturnValue(
      new Promise((resolve) => {
        resolveRefresh = resolve;
      }),
    );
    vi.spyOn(authClient, 'logout').mockResolvedValue(undefined);
    const { result } = await loggedIn(60);

    await act(async () => {
      await result.current.logout();
    });
    await act(async () => {
      resolveRefresh(pair(2));
    });

    expect(result.current.session).toBeNull();
  });
});
