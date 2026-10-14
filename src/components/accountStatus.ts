import type { AccountStatus } from '../api/adminUsersClient';

const STATUS_LABELS: Record<AccountStatus, string> = {
  ACTIVE: 'Activa',
  SUSPENDED: 'Bloqueada',
  UNDER_REVIEW: 'En revisión',
  DELETED: 'Eliminada',
};

const STATUS_TONES: Record<AccountStatus, 'ok' | 'warn' | 'danger'> = {
  ACTIVE: 'ok',
  SUSPENDED: 'danger',
  UNDER_REVIEW: 'warn',
  DELETED: 'warn',
};

/** Etiqueta del estado; un valor que el Backoffice todavía no conoce se muestra tal cual. */
export function statusLabel(status: AccountStatus): string {
  return STATUS_LABELS[status] ?? status;
}

export function statusClassName(status: AccountStatus): string {
  return `status status-${STATUS_TONES[status] ?? 'warn'}`;
}

/**
 * Identity guarda los textos libres con las entidades HTML escapadas
 * (`HtmlUtils.htmlEscape`). React ya escapa al renderizar, así que se
 * decodifican para no mostrar `&amp;` literal; el resultado solo se usa como
 * texto, nunca como HTML.
 */
export function decodeEntities(value: string): string {
  return new DOMParser().parseFromString(value, 'text/html').documentElement.textContent ?? value;
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('es-AR', { dateStyle: 'short' });
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short', hour12: false });
}
