import { AdminApiError } from './adminUsersClient';
import { GatewayConfigError } from './authClient';

/**
 * Texto para mostrar ante un error de las rutas `/admin/users`. El 404 depende
 * de qué se pidió, así que lo da cada llamador.
 */
export function adminErrorMessage(caught: unknown, notFound: string): string {
  if (caught instanceof AdminApiError) {
    if (caught.status === 401) {
      // authFetch ya intentó renovar: si sigue en 401 la sesión terminó y
      // ProtectedRoute lleva al login con el motivo.
      return 'Tu sesión expiró. Volvé a iniciar sesión.';
    }
    if (caught.status === 403) {
      return `No tenés permiso para esta acción. ${caught.message}`;
    }
    if (caught.status === 404) {
      return notFound;
    }
    return caught.message;
  }
  if (caught instanceof GatewayConfigError) {
    console.error('[backoffice] configuración de la entrada pública inválida:', caught);
    return (
      'El Backoffice está mal configurado y no puede contactar al Gateway. ' +
      'Avisale al equipo: reintentar no lo va a resolver.'
    );
  }
  return 'No se pudo conectar con el servidor. Intentá de nuevo.';
}
