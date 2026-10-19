import { describe, expect, it } from 'vitest';
import { canSuspend } from './canSuspend';

describe('canSuspend', () => {
  it.each([
    ['MODERATOR', 'USER', true],
    ['MODERATOR', 'MODERATOR', false],
    ['MODERATOR', 'SUPERADMIN', false],
    ['SUPERADMIN', 'USER', true],
    ['SUPERADMIN', 'MODERATOR', true],
    ['SUPERADMIN', 'SUPERADMIN', false],
  ] as const)('%s sobre %s → %s', (actor, target, expected) => {
    expect(canSuspend(actor, target)).toBe(expected);
  });
});
