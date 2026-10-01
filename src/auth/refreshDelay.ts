/** Se renueva un minuto antes de que venza el access token. */
const REFRESH_MARGIN_MS = 60_000;
/** Piso de la espera: ninguna configuración del backend puede llevarla a 0 y armar un loop. */
export const MIN_REFRESH_DELAY_MS = 5_000;
/** Si el backend no informa una duración válida, se renueva con esta frecuencia. */
export const UNKNOWN_LIFETIME_REFRESH_MS = 60_000;

/**
 * Cuánto esperar para renovar un token que dura `expiresIn` segundos: un minuto
 * antes de que venza o, con tokens cortos (jwt.access-token-expiration de 60 s
 * o menos), a la mitad de su vida. Nunca menos que el piso.
 */
export function refreshDelayMs(expiresIn: unknown): number {
  if (typeof expiresIn !== 'number' || !Number.isFinite(expiresIn) || expiresIn <= 0) {
    return UNKNOWN_LIFETIME_REFRESH_MS;
  }
  const lifetimeMs = expiresIn * 1000;
  return Math.max(lifetimeMs - REFRESH_MARGIN_MS, lifetimeMs / 2, MIN_REFRESH_DELAY_MS);
}
