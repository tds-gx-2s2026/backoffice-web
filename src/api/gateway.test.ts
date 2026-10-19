import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminLogin, logout } from './authClient';
import { GatewayConfigError, resolveIdentityBase, resolveSocialBase } from './gatewayBase';

// La resolución de la base es una función pura, así que la matriz de configs
// se prueba sin mocks ni env stubs; abajo quedan solo los dos casos que sí
// necesitan mirar el fetch real.
describe('resolveIdentityBase', () => {
  it('agrega /identity una sola vez y normaliza la barra final', () => {
    expect(resolveIdentityBase({ VITE_GATEWAY_URL: 'https://gateway.example/api' })).toBe(
      'https://gateway.example/api/identity',
    );
    expect(resolveIdentityBase({ VITE_GATEWAY_URL: 'https://gateway.example/api//' })).toBe(
      'https://gateway.example/api/identity',
    );
  });

  it('el Gateway tiene prioridad sobre la variable directa', () => {
    expect(
      resolveIdentityBase({
        VITE_GATEWAY_URL: 'https://gateway.example/api',
        VITE_API_BASE_URL: 'http://identity',
      }),
    ).toBe('https://gateway.example/api/identity');
  });

  it('tolera espacios sueltos alrededor del valor del .env', () => {
    expect(resolveIdentityBase({ VITE_GATEWAY_URL: '  https://gateway.example/api  ' })).toBe(
      'https://gateway.example/api/identity',
    );
  });

  it.each([
    ['sin /api', 'https://gateway.example'],
    ['con /identity ya incluido', 'https://gateway.example/api/identity'],
    ['bajo un subpath', 'https://gateway.example/gw/api'],
    ['sin esquema', 'gateway.example/api'],
    ['con esquema no HTTP', 'ftp://gateway.example/api'],
    ['con query string', 'https://gateway.example/api?x=1'],
    ['con fragmento', 'https://gateway.example/api#f'],
    ['con credenciales', 'https://user:pass@gateway.example/api'],
    ['con /api en otra capitalización', 'https://gateway.example/API'],
    ['vacío', ''],
    ['solo espacios', '   '],
  ])('rechaza una base %s sin caer al modo directo', (_caso, base) => {
    expect(() =>
      resolveIdentityBase({ VITE_GATEWAY_URL: base, VITE_API_BASE_URL: 'http://identity' }),
    ).toThrow(GatewayConfigError);
  });

  it('usa la variable directa solo si está configurada explícitamente', () => {
    expect(resolveIdentityBase({ VITE_API_BASE_URL: 'http://localhost:8080/' })).toBe(
      'http://localhost:8080',
    );
  });

  // Este es el caso que importa: sin configuración no hay default a localhost,
  // porque un bundle así se saltearía el Gateway sin que nadie se enterara.
  it('sin ninguna variable configurada falla, en vez de elegir un default', () => {
    expect(() => resolveIdentityBase({})).toThrow(GatewayConfigError);
    expect(() => resolveIdentityBase({})).toThrow(/VITE_GATEWAY_URL/);
  });
});

describe('resolveSocialBase', () => {
  it('con Gateway agrega /social y valida igual que Identity', () => {
    expect(resolveSocialBase({ VITE_GATEWAY_URL: 'https://x/api' })).toBe('https://x/api/social');
  });

  it('rechaza un Gateway inválido sin caer al modo directo', () => {
    expect(() =>
      resolveSocialBase({ VITE_GATEWAY_URL: 'https://x', VITE_SOCIAL_BASE_URL: 'http://social' }),
    ).toThrow(GatewayConfigError);
  });

  it('sin Gateway usa la variable directa recortada y sin barra final', () => {
    expect(resolveSocialBase({ VITE_SOCIAL_BASE_URL: ' http://localhost:8000/ ' })).toBe(
      'http://localhost:8000',
    );
  });

  it('sin Gateway ni variable directa falla, en vez de elegir un default', () => {
    expect(() => resolveSocialBase({})).toThrow(GatewayConfigError);
  });
});

describe('rutas de Identity por el Gateway', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('login administrativo y logout salen por la misma base', async () => {
    vi.stubEnv('VITE_GATEWAY_URL', 'https://gateway.example/api/');
    vi.stubEnv('VITE_API_BASE_URL', 'http://identity');
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ accessToken: 'token' }), {
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    await adminLogin('ana', 'password');
    await logout('token');

    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
      'https://gateway.example/api/identity/auth/admin/login',
      'https://gateway.example/api/identity/auth/logout',
    ]);
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe('Bearer token');
  });

  it('una config inválida no dispara ningún request, ni en login ni en logout', async () => {
    vi.stubEnv('VITE_GATEWAY_URL', 'https://gateway.example');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(adminLogin('ana', 'password')).rejects.toThrow(GatewayConfigError);
    await expect(logout('token')).rejects.toThrow(GatewayConfigError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sin configuración tampoco le pega a Identity directo', async () => {
    vi.stubEnv('VITE_GATEWAY_URL', undefined);
    vi.stubEnv('VITE_API_BASE_URL', undefined);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(adminLogin('ana', 'password')).rejects.toThrow(GatewayConfigError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
