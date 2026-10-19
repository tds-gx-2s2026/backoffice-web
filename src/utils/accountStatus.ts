import type { AccountStatus } from '../api/adminUsersClient';

export const STATUS_LABELS: Record<AccountStatus, string> = {
  ACTIVE: 'Activa',
  UNDER_REVIEW: 'En revisión',
  SUSPENDED: 'Bloqueada',
  DELETED: 'Eliminada',
};

export const STATUS_TONES: Record<AccountStatus, 'ok' | 'warn' | 'danger'> = {
  ACTIVE: 'ok',
  UNDER_REVIEW: 'warn',
  SUSPENDED: 'danger',
  DELETED: 'warn',
};
