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
          admin({ email: 'suspendido@udesa.edu.ar', status: 'SUSPENDED' }),
          admin({ email: 'pendiente@udesa.edu.ar', mustChangePassword: true, temporaryPasswordExpiresAt: inOneDay }),
          admin({ email: 'vencido@udesa.edu.ar', mustChangePassword: true, temporaryPasswordExpiresAt: anHourAgo }),
        ],
        () => json(500, {}),
      ),
    );

    const row = (email: string) => screen.getByText(email).closest('tr')!;
    await screen.findByText('activo@udesa.edu.ar');
    expect(within(row('activo@udesa.edu.ar')).getByText('Activo')).toBeInTheDocument();
    expect(within(row('suspendido@udesa.edu.ar')).getByText('Suspendido')).toBeInTheDocument();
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

    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    await user.click(screen.getByRole('button', { name: 'Copiar' }));
    expect(writeText).toHaveBeenCalledWith('Temporal1234abcd');
    expect(await screen.findByRole('button', { name: 'Copiada' })).toBeInTheDocument();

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

  it('muestra carga inicial y estado vacío cuando no hay administradores', async () => {
    let resolveList!: (list: AdminAccount[]) => void;
    const authFetch = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveList = (list) => resolve(json(200, list));
        }),
    );
    renderPage(authFetch);

    expect(screen.getByText('Cargando administradores…')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();

    resolveList([]);
    expect(await screen.findByText('Todavía no hay administradores registrados.')).toBeInTheDocument();
    expect(screen.queryByText('Cargando administradores…')).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('si la lista no carga ofrece Reintentar ante fallas transitorias', async () => {
    let attempts = 0;
    const authFetch = vi.fn(async () => {
      attempts += 1;
      if (attempts === 1) {
        return json(503, { error: 'Servicio de identidad no disponible' });
      }
      return json(200, [admin({ email: 'recuperado@udesa.edu.ar' })]);
    });
    const user = userEvent.setup();
    renderPage(authFetch);

    expect(await screen.findByRole('alert')).toHaveTextContent('Servicio de identidad no disponible');
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('recuperado@udesa.edu.ar')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
  });

  it('403 al listar muestra mensaje legible en español sin botón Reintentar', async () => {
    renderPage(vi.fn(async () => json(403, { error: 'Forbidden' })));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No tenés permiso para esta acción.');
    expect(alert).not.toHaveTextContent('Forbidden');
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
  });

  it('traduce errores crudos en inglés al crear y conserva la tabla si falla regenerar contraseña', async () => {
    const expired = admin({ email: 'vencido@udesa.edu.ar', mustChangePassword: true, temporaryPasswordExpiresAt: anHourAgo });
    const authFetch = backend([expired], (url) => {
      if (url.endsWith('/temporary-password')) {
        return json(500, { error: 'NullPointerException at AdminController.java:42' });
      }
      return json(409, { error: 'Email already exists' });
    });
    const user = userEvent.setup();
    renderPage(authFetch);

    await screen.findByText('vencido@udesa.edu.ar');

    await user.type(screen.getByLabelText(/^email/i), 'ana@udesa.edu.ar');
    await user.type(screen.getByLabelText(/^usuario/i), '@ana_mod');
    await user.type(screen.getByLabelText(/nombre visible/i), 'Ana');
    await user.click(screen.getByRole('button', { name: /crear administrador/i }));

    const alerts = await screen.findAllByRole('alert');
    expect(alerts[0]).toHaveTextContent(
      'La acción no se puede completar porque el estado cambió. Actualizá e intentá de nuevo.',
    );
    expect(alerts[0]).not.toHaveTextContent('Email already exists');

    await user.click(screen.getByRole('button', { name: /generar nueva contraseña para vencido/i }));

    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));
    expect(screen.getAllByRole('alert')[1]).toHaveTextContent(
      'El servidor no está disponible en este momento. Intentá de nuevo en unos minutos.',
    );
    expect(screen.getByRole('table')).toBeInTheDocument();
  });

  it('si falla la relectura tras crear un admin conserva la tabla y ofrece Reintentar', async () => {
    const existing = admin({
      email: 'existente@udesa.edu.ar',
      mustChangePassword: true,
      temporaryPasswordExpiresAt: anHourAgo,
    });
    const created = admin({ email: 'nuevo@udesa.edu.ar', mustChangePassword: true, temporaryPasswordExpiresAt: inOneDay });
    let listCalls = 0;
    const authFetch = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        return json(201, { admin: created, temporaryPassword: 'Temporal1234abcd', temporaryPasswordExpiresAt: inOneDay });
      }
      listCalls += 1;
      if (listCalls === 1) return json(200, [existing]);
      if (listCalls === 2) return json(503, { error: 'Servicio de identidad no disponible' });
      return json(200, [existing, created]);
    });
    const user = userEvent.setup();
    renderPage(authFetch);

    await screen.findByText('existente@udesa.edu.ar');
    await user.type(screen.getByLabelText(/^email/i), 'nuevo@udesa.edu.ar');
    await user.type(screen.getByLabelText(/^usuario/i), '@nuevo_mod');
    await user.type(screen.getByLabelText(/nombre visible/i), 'Nuevo');
    await user.click(screen.getByRole('button', { name: /crear administrador/i }));

    expect(await screen.findByText('Temporal1234abcd')).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent('Servicio de identidad no disponible');
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: 'existente@udesa.edu.ar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /generar nueva contraseña para existente/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByRole('cell', { name: 'nuevo@udesa.edu.ar' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('si falla la relectura por red tras regenerar contraseña conserva la tabla y ofrece Reintentar', async () => {
    const expired = admin({
      email: 'vencido@udesa.edu.ar',
      mustChangePassword: true,
      temporaryPasswordExpiresAt: anHourAgo,
    });
    let listCalls = 0;
    const authFetch = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        return json(200, {
          admin: { ...expired, temporaryPasswordExpiresAt: inOneDay },
          temporaryPassword: 'Otra5678temporal',
          temporaryPasswordExpiresAt: inOneDay,
        });
      }
      listCalls += 1;
      if (listCalls === 1) return json(200, [expired]);
      if (listCalls === 2) throw new TypeError('Failed to fetch');
      return json(200, [{ ...expired, temporaryPasswordExpiresAt: inOneDay }]);
    });
    const user = userEvent.setup();
    renderPage(authFetch);

    await user.click(await screen.findByRole('button', { name: /generar nueva contraseña para vencido/i }));

    expect(await screen.findByText('Otra5678temporal')).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent(/no se pudo conectar/i);
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /generar nueva contraseña para vencido/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText(/pendiente de primer ingreso/i)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('limpia el error de regeneración (actionError) cuando después sale bien un alta', async () => {
    const expired = admin({
      email: 'vencido@udesa.edu.ar',
      mustChangePassword: true,
      temporaryPasswordExpiresAt: anHourAgo,
    });
    const created = admin({
      email: 'nuevo@udesa.edu.ar',
      mustChangePassword: true,
      temporaryPasswordExpiresAt: inOneDay,
    });
    const admins: AdminAccount[] = [expired];
    const authFetch = backend(admins, (url) => {
      if (url.endsWith('/temporary-password')) {
        return json(409, { error: 'La cuenta ya cambió su contraseña' });
      }
      admins.push(created);
      return json(201, {
        admin: created,
        temporaryPassword: 'Temporal1234abcd',
        temporaryPasswordExpiresAt: inOneDay,
      });
    });
    const user = userEvent.setup();
    renderPage(authFetch);

    await user.click(await screen.findByRole('button', { name: /generar nueva contraseña para vencido/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('La cuenta ya cambió su contraseña');

    await user.type(screen.getByLabelText(/^email/i), 'nuevo@udesa.edu.ar');
    await user.type(screen.getByLabelText(/^usuario/i), '@nuevo_mod');
    await user.type(screen.getByLabelText(/nombre visible/i), 'Nuevo');
    await user.click(screen.getByRole('button', { name: /crear administrador/i }));

    expect(await screen.findByText('Temporal1234abcd')).toBeInTheDocument();
    expect(screen.queryByText('La cuenta ya cambió su contraseña')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
