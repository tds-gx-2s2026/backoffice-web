import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as authClient from '../api/authClient';
import { AuthProvider, useAuth } from './AuthContext';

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
