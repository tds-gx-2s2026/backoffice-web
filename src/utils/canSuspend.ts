import type { AdminUser } from '../api/adminUsersClient';
import type { AdminRole } from '../auth/jwt';

/**
 * Espejo de `manageableTarget` de Identity, solo para no ofrecer "Suspender
 * cuenta" cuando ya se sabe que el backend lo va a rechazar (#166). No es la
 * autorización: Identity vuelve a validarlo y su 403 se muestra igual.
 */
export function canSuspend(actorRole: AdminRole, targetRole: AdminUser['role']): boolean {
  if (targetRole === 'USER') {
    return actorRole === 'MODERATOR' || actorRole === 'SUPERADMIN';
  }
  if (targetRole === 'MODERATOR') {
    return actorRole === 'SUPERADMIN';
  }
  return false;
}
