import { describe, expect, it, vi } from 'vitest';
import {
  AdminApiError,
  createAdmin,
  listAdmins,
  regenerateTemporaryPassword,
} from './adminsClient';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('adminsClient', () => {
  it('lista los administradores por la ruta del Gateway', async () => {
    const authFetch = vi.fn().mockResolvedValue(jsonResponse(200, []));

    await listAdmins(authFetch);

    expect(authFetch).toHaveBeenCalledWith(expect.stringMatching(/\/api\/identity\/admin\/admins$/));
  });

  it('crea un administrador con el cuerpo esperado', async () => {
    const authFetch = vi.fn().mockResolvedValue(
      jsonResponse(201, { admin: {}, temporaryPassword: 'Temporal1234abcd', temporaryPasswordExpiresAt: 'x' }),
    );

    const credential = await createAdmin(authFetch, {
      email: 'mod@udesa.edu.ar',
      username: '@mod',
      displayName: 'Mod',
      role: 'MODERATOR',
    });

    expect(credential.temporaryPassword).toBe('Temporal1234abcd');
    expect(authFetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/admin\/admins$/),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ email: 'mod@udesa.edu.ar', username: '@mod', displayName: 'Mod', role: 'MODERATOR' }),
      }),
    );
  });

  it('regenera la contraseña temporal del admin indicado', async () => {
    const authFetch = vi.fn().mockResolvedValue(
      jsonResponse(200, { admin: {}, temporaryPassword: 'Otra', temporaryPasswordExpiresAt: 'x' }),
    );

    await regenerateTemporaryPassword(authFetch, '550e8400-e29b-41d4-a716-446655440000');

    expect(authFetch).toHaveBeenCalledWith(
      expect.stringMatching(/\/admin\/admins\/550e8400-e29b-41d4-a716-446655440000\/temporary-password$/),
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('un error del backend se propaga con su mensaje y status', async () => {
    const authFetch = vi
      .fn()
      .mockResolvedValue(jsonResponse(409, { error: 'Ya existe una cuenta con ese email' }));

    await expect(
      createAdmin(authFetch, { email: 'a@udesa.edu.ar', username: '@aaa', displayName: 'A', role: 'MODERATOR' }),
    ).rejects.toMatchObject(new AdminApiError(409, 'Ya existe una cuenta con ese email'));
  });
});
