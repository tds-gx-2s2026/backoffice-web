import { describe, expect, it } from 'vitest';
import { MIN_REFRESH_DELAY_MS, UNKNOWN_LIFETIME_REFRESH_MS, refreshDelayMs } from './refreshDelay';

describe('refreshDelayMs', () => {
  it('con un token normal renueva un minuto antes de que venza', () => {
    expect(refreshDelayMs(900)).toBe(840_000);
  });

  it('con un token de 60 s o menos renueva a la mitad de su vida, no en 0', () => {
    expect(refreshDelayMs(60)).toBe(30_000);
    expect(refreshDelayMs(30)).toBe(15_000);
  });

  it('nunca baja del piso, aunque el token dure muy poco', () => {
    expect(refreshDelayMs(2)).toBe(MIN_REFRESH_DELAY_MS);
  });

  it.each([undefined, null, Number.NaN, Infinity, 0, -5, '900'])(
    'con un expiresIn inválido (%s) usa una espera fija',
    (expiresIn) => {
      expect(refreshDelayMs(expiresIn)).toBe(UNKNOWN_LIFETIME_REFRESH_MS);
    },
  );
});
