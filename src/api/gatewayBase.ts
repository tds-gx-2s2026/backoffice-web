/**
 * Resolución de la base pública de identity-service (#202).
 *
 * Vive separado de authClient porque la misma regla se aplica dos veces: en
 * runtime (este módulo, vía import.meta.env) y en build time (vite.config.ts,
 * vía loadEnv). Por eso recibe el env por parámetro en vez de leerlo: así es
 * una función pura, testeable y usable desde Node.
 */

/** Config inválida o ausente. Distinguible de una falla de red o del backend. */
export class GatewayConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GatewayConfigError';
  }
}

export interface GatewayEnv {
  readonly VITE_GATEWAY_URL?: string;
  readonly VITE_API_BASE_URL?: string;
}

const GATEWAY_HINT = 'VITE_GATEWAY_URL debe ser una URL HTTP(S) terminada en /api.';

const MISSING_HINT =
  'Falta configurar VITE_GATEWAY_URL con la entrada pública del Gateway terminada en /api ' +
  '(ver .env.example). Para pegarle directo a identity-service, configurá VITE_API_BASE_URL ' +
  'de forma explícita.';

/**
 * Devuelve la base contra la que se arman las rutas de Identity.
 *
 * Orden: Gateway (recomendado) > identity-service directo (opción explícita de
 * desarrollo local) > error. No hay default: un bundle sin configurar tiene que
 * fallar, no pegarle a localhost por su cuenta y saltearse el Gateway.
 */
export function resolveIdentityBase(env: GatewayEnv): string {
  const gateway = env.VITE_GATEWAY_URL;

  // Presente pero vacío es un error de configuración, no "no configurado": si
  // lo tratáramos como ausente, un `VITE_GATEWAY_URL=` en el .env se caería
  // sin ruido al modo directo.
  if (gateway !== undefined && gateway.trim() === '') {
    throw new GatewayConfigError(GATEWAY_HINT);
  }

  if (gateway !== undefined) {
    // El .trim() evita que un espacio suelto en el .env pase la validación y
    // recién falle contra el Gateway como un 404 por el %20.
    const base = gateway.trim().replace(/\/+$/, '');
    let url: URL;
    try {
      url = new URL(base);
    } catch {
      throw new GatewayConfigError(GATEWAY_HINT);
    }
    // El catch de arriba cubre solo el parseo: la validación va afuera del try
    // para no reetiquetar como error de config cualquier cosa que se agregue
    // adentro más adelante.
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.pathname !== '/api' ||
      url.search ||
      url.hash ||
      url.username ||
      url.password
    ) {
      throw new GatewayConfigError(GATEWAY_HINT);
    }
    return `${base}/identity`;
  }

  const direct = env.VITE_API_BASE_URL?.trim();
  if (direct) {
    return direct.replace(/\/+$/, '');
  }

  throw new GatewayConfigError(MISSING_HINT);
}
