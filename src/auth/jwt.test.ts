import { describe, expect, it } from 'vitest';
import { InvalidAccessTokenError, decodeAccessToken } from './jwt';

function fakeJwt(payload: Record<string, unknown>): string {
  const base64Url = (input: string) =>
    btoa(input).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const header = base64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64Url(JSON.stringify(payload));
  return `${header}.${body}.signature-no-verificada-en-el-front`;
}

describe('decodeAccessToken', () => {
  it('extrae sub, role y sid del payload', () => {
    const token = fakeJwt({ sub: 'user-1', role: 'SUPERADMIN', sid: 'session-1' });

    const claims = decodeAccessToken(token);

    expect(claims).toEqual({ sub: 'user-1', role: 'SUPERADMIN', sid: 'session-1' });
  });

  it('decodifica base64url con caracteres - y _ correctamente', () => {
    // un payload que produce '+' y '/' en base64 estándar
    const token = fakeJwt({ sub: '>>??>>??', role: 'MODERATOR', sid: 's' });

    const claims = decodeAccessToken(token);

    expect(claims.sub).toBe('>>??>>??');
  });

  it('token sin el formato esperado lanza InvalidAccessTokenError', () => {
    expect(() => decodeAccessToken('no-es-un-jwt')).toThrow(InvalidAccessTokenError);
  });

  it('payload que no es JSON lanza InvalidAccessTokenError', () => {
    expect(() => decodeAccessToken('a.%%%.c')).toThrow(InvalidAccessTokenError);
  });

  it('payload sin rol reconocido lanza InvalidAccessTokenError', () => {
    const token = fakeJwt({ sub: 'user-1', role: 'ROOT', sid: 's' });

    expect(() => decodeAccessToken(token)).toThrow(InvalidAccessTokenError);
  });
});
