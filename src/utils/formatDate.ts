/** Fecha y hora cortas en formato argentino de 24 h. */
export function formatDate(iso: string): string {
  return new Date(iso).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short', hour12: false });
}
