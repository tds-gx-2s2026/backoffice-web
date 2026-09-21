import { afterEach, expect, it, vi } from 'vitest';
import { adminLogin, logout } from './authClient';
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
it('routes administrative login and logout through the same gateway', async () => {
  vi.stubEnv('VITE_GATEWAY_URL', 'https://gateway.example/api/');
  vi.stubEnv('VITE_API_BASE_URL', 'http://identity');
  const fetch = vi.fn().mockResolvedValue({ok: true, json: async () => ({accessToken: 'token'})});
  vi.stubGlobal('fetch', fetch);
  await adminLogin('ana', 'password');
  await logout('token');
  expect(fetch.mock.calls.map(c => c[0])).toEqual(['https://gateway.example/api/identity/auth/admin/login', 'https://gateway.example/api/identity/auth/logout']);
  expect(fetch.mock.calls[1][1].headers.Authorization).toBe('Bearer token');
});
it('rejects invalid gateway configuration instead of bypassing it', async () => {
  vi.stubEnv('VITE_GATEWAY_URL', 'https://gateway.example');
  const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
  await expect(adminLogin('ana', 'password')).rejects.toThrow('VITE_GATEWAY_URL');
  expect(fetch).not.toHaveBeenCalled();
});
