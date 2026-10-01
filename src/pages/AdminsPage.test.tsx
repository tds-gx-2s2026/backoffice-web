import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { AdminAccount } from '../api/adminsClient';
import { AuthContextTestProvider } from '../auth/AuthContextTestProvider';
import { AdminsPage } from './AdminsPage';

const inOneDay = new Date(Date.now() + 24 * 3600_000).toISOString();
const anHourAgo = new Date(Date.now() - 3600_000).toISOString();

function admin(overrides: Partial<AdminAccount>): AdminAccount {
  return {
    id: crypto.randomUUID(),
    email: 'mod@udesa.edu.ar',
    username: '@mod',
    displayName: 'Mod',
    role: 'MODERATOR',
    status: 'ACTIVE',
    mustChangePassword: false,
    temporaryPasswordExpiresAt: null,
    ...overrides,
  };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/** Backend falso: GET devuelve la lista; los POST responden según `onPost`. */
function backend(admins: AdminAccount[], onPost: (url: string, init: RequestInit) => Response) {
  return vi.fn(async (url: string, init?: RequestInit) =>
    init?.method === 'POST' ? onPost(url, init) : json(200, admins),
  );
}

function renderPage(authFetch: ReturnType<typeof backend>) {
  return render(
    <AuthContextTestProvider
      session={{ accessToken: 'a', refreshToken: 'r', claims: { sub: 'u1', role: 'SUPERADMIN', sid: 's1' } }}
      authFetch={authFetch}
    >
      <MemoryRouter>
        <AdminsPage />
      </MemoryRouter>
    </AuthContextTestProvider>,
  );
}

describe('AdminsPage', () => {
  it('lista los administradores con su estado', async () => {
    renderPage(
      backend(
        [
          admin({ email: 'activo@udesa.edu.ar' }),
          admin({ email: 'pendiente@udesa.edu.ar', mustChangePassword: true, temporaryPasswordExpiresAt: inOneDay }),
          admin({ email: 'vencido@udesa.edu.ar', mustChangePassword: true, temporaryPasswordExpiresAt: anHourAgo }),
        ],
        () => json(500, {}),
      ),
    );

    const row = (email: string) => screen.getByText(email).closest('tr')!;
    await screen.findByText('activo@udesa.edu.ar');
    expect(within(row('activo@udesa.edu.ar')).getByText('Activo')).toBeInTheDocument();
    expect(within(row('activo@udesa.edu.ar')).queryByRole('button')).not.toBeInTheDocument();
    expect(within(row('pendiente@udesa.edu.ar')).getByText(/pendiente de primer ingreso/i)).toBeInTheDocument();
    expect(within(row('vencido@udesa.edu.ar')).getByText(/contraseña temporal vencida/i)).toBeInTheDocument();
    expect(
      within(row('vencido@udesa.edu.ar')).getByRole('button', { name: /generar nueva contraseña/i }),
    ).toBeInTheDocument();
  });

  it('al crear muestra la contraseña temporal una vez y actualiza la lista', async () => {
    const created = admin({ email: 'nuevo@udesa.edu.ar', mustChangePassword: true, temporaryPasswordExpiresAt: inOneDay });
    const admins: AdminAccount[] = [];
    const authFetch = backend(admins, (_url, init) => {
      admins.push(created);
      expect(JSON.parse(init.body as string)).toEqual({
        email: 'nuevo@udesa.edu.ar',
        username: '@nuevo_mod',
        displayName: 'Nuevo',
        role: 'SUPERADMIN',
      });
      return json(201, { admin: created, temporaryPassword: 'Temporal1234abcd', temporaryPasswordExpiresAt: inOneDay });
    });
    const user = userEvent.setup();
    renderPage(authFetch);

    await user.type(screen.getByLabelText(/^email/i), 'nuevo@udesa.edu.ar');
    // Sin @: la pantalla lo agrega.
    await user.type(screen.getByLabelText(/^usuario/i), 'nuevo_mod');
    await user.type(screen.getByLabelText(/nombre visible/i), 'Nuevo');
    await user.selectOptions(screen.getByLabelText(/^rol/i), 'SUPERADMIN');
    await user.click(screen.getByRole('button', { name: /crear administrador/i }));

    expect(await screen.findByText('Temporal1234abcd')).toBeInTheDocument();
    expect(screen.getByText(/no se va a volver a mostrar/i)).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByText('nuevo@udesa.edu.ar').length).toBeGreaterThan(0));
    expect(screen.getByRole('cell', { name: 'nuevo@udesa.edu.ar' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /listo/i }));
    expect(screen.queryByText('Temporal1234abcd')).not.toBeInTheDocument();
  });

  it('muestra el error del backend al crear (por ejemplo, email en uso)', async () => {
    const user = userEvent.setup();
    renderPage(backend([], () => json(409, { error: 'Ya existe una cuenta con ese email' })));

    await user.type(screen.getByLabelText(/^email/i), 'ana@udesa.edu.ar');
    await user.type(screen.getByLabelText(/^usuario/i), '@ana_mod');
    await user.type(screen.getByLabelText(/nombre visible/i), 'Ana');
    await user.click(screen.getByRole('button', { name: /crear administrador/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Ya existe una cuenta con ese email');
  });

  it('regenera la contraseña de un admin con la temporal vencida', async () => {
    const expired = admin({ email: 'vencido@udesa.edu.ar', mustChangePassword: true, temporaryPasswordExpiresAt: anHourAgo });
    const authFetch = backend([expired], (url) => {
      expect(url).toContain(`/admin/admins/${expired.id}/temporary-password`);
      return json(200, {
        admin: { ...expired, temporaryPasswordExpiresAt: inOneDay },
        temporaryPassword: 'Otra5678temporal',
        temporaryPasswordExpiresAt: inOneDay,
      });
    });
    const user = userEvent.setup();
    renderPage(authFetch);

    await user.click(await screen.findByRole('button', { name: /generar nueva contraseña para vencido/i }));

    expect(await screen.findByText('Otra5678temporal')).toBeInTheDocument();
  });

  it('si la lista no carga lo avisa', async () => {
    renderPage(vi.fn(async () => json(503, { error: 'Servicio de identidad no disponible' })));

    expect(await screen.findByRole('alert')).toHaveTextContent('Servicio de identidad no disponible');
  });
});
