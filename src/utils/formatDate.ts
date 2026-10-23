/** Fecha y hora cortas en formato argentino de 24 h. */
export function formatDate(iso: string): string {
  return new Date(iso).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short', hour12: false });
}

/** Solo la fecha corta, sin hora (p. ej. la fecha de registro de una cuenta). */
export function formatShortDate(iso: string): string {
  return new Date(iso).toLocaleDateString('es-AR', { dateStyle: 'short' });
}
