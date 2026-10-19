import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuditLogEntry, AuditLogPage } from '../api/auditLogsClient';
import { AuthContextTestProvider } from '../auth/AuthContextTestProvider';
import type { AuthContextValue } from '../auth/useAuth';
import { AuditPage } from './AuditPage';

const USER_ID = '1f3a2b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b';
const OTHER_ID = '9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';

function entry(overrides: Partial<AuditLogEntry>): AuditLogEntry {
  return {
    id: 1,
    createdAt: new Date(2026, 9, 17, 15, 3, 11).toISOString(),
    actorId: '8c0e1d2f-3a4b-4c5d-8e6f-7a8b9c0d1e2f',
    actorEmail: 'super@udesa.edu.ar',
    action: 'BLOQUEO_USUARIO',
    targetUserId: USER_ID,
    targetUsername: '@ana',
    detail: 'Spam reiterado',
    ...overrides,
  };
}

function page(items: AuditLogEntry[], overrides: Partial<AuditLogPage> = {}): AuditLogPage {
  return { items, page: 0, size: 20, totalElements: items.length, totalPages: items.length > 0 ? 1 : 0, ...overrides };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/** Backend falso: responde la página que se pide en `?page=N`. */
function backend(pages: AuditLogPage[]) {
  return vi.fn(async (url: string) => json(200, pages[Number(new URL(url).searchParams.get('page'))]));
}

function renderPage(authFetch: AuthContextValue['authFetch']) {
  return render(
    <AuthContextTestProvider
      session={{ accessToken: 'a', refreshToken: 'r', claims: { sub: 'u1', role: 'SUPERADMIN', sid: 's1' } }}
      authFetch={authFetch}
    >
      <MemoryRouter>
        <AuditPage />
      </MemoryRouter>
    </AuthContextTestProvider>,
  );
}

/** Filas de datos de la tabla (sin la de encabezados), cada una como lista de celdas. */
function bodyRows(): string[][] {
  const [, ...rows] = within(screen.getByRole('table')).getAllByRole('row');
  return rows.map((row) => within(row).getAllByRole('cell').map((cell) => cell.textContent ?? ''));
}

describe('AuditPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('muestra los registros en el orden recibido, con la fecha local en 24 h y con segundos', async () => {
    // Ni los ids [5, 9, 2] ni las fechas (17, 15 y 16/10) siguen un orden, ascendente
    // o descendente: si la pantalla reordenara por cualquiera de los dos, las filas cambiarían.
    const authFetch = backend([
      page([
        entry({ id: 5, createdAt: new Date(2026, 9, 17, 15, 3, 11).toISOString(), actorEmail: 'primero@udesa.edu.ar' }),
        entry({ id: 9, createdAt: new Date(2026, 9, 15, 9, 0, 5).toISOString(), actorEmail: 'segundo@udesa.edu.ar' }),
        entry({ id: 2, createdAt: new Date(2026, 9, 16, 20, 45, 0).toISOString(), actorEmail: 'tercero@udesa.edu.ar' }),
      ]),
    ]);
    renderPage(authFetch);

    const table = await screen.findByRole('table', { name: /acciones administrativas/i });
    expect(within(table).getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      'Fecha y hora',
      'Administrador',
      'Acción',
      'Usuario afectado',
      'Detalle',
    ]);
    const rows = bodyRows();
    expect(rows.map((cells) => cells[1])).toEqual([
      'primero@udesa.edu.ar',
      'segundo@udesa.edu.ar',
      'tercero@udesa.edu.ar',
    ]);
    expect(rows.map((cells) => cells[0])).toEqual(['17/10/26, 15:03:11', '15/10/26, 09:00:05', '16/10/26, 20:45:00']);
    expect(authFetch).toHaveBeenCalledWith(expect.stringMatching(/\/admin\/audit-logs\?page=0$/));
  });

  it('una fecha que no se puede interpretar se muestra tal cual llega', async () => {
    renderPage(backend([page([entry({ createdAt: 'sin-fecha' })])]));

    await screen.findByRole('table');
    expect(bodyRows()[0][0]).toBe('sin-fecha');
  });

  it('muestra las acciones en castellano y un código desconocido tal cual', async () => {
    renderPage(
      backend([
        page([
          entry({ id: 1, action: 'BLOQUEO_USUARIO' }),
          entry({ id: 2, action: 'DESBLOQUEO_USUARIO' }),
          entry({ id: 3, action: 'ALTA_ADMINISTRADOR' }),
          entry({ id: 4, action: 'NUEVA_CONTRASENA_TEMPORAL' }),
          entry({ id: 5, action: 'EXPORTACION_USUARIOS' }),
          entry({ id: 6, action: 'BORRADO_FORZADO' }),
        ]),
      ]),
    );

    await screen.findByRole('table');
    expect(bodyRows().map((cells) => cells[2])).toEqual([
      'Bloqueo de usuario',
      'Reactivación de usuario',
      'Alta de administrador',
      'Nueva contraseña temporal',
      'Exportación de usuarios',
      'BORRADO_FORZADO',
    ]);
  });

  it('el usuario afectado muestra el handle y el ID, solo el ID sin handle, o "—" sin cuenta afectada', async () => {
    renderPage(
      backend([
        page([
          entry({ id: 1, targetUserId: USER_ID, targetUsername: '@ana' }),
          entry({ id: 2, targetUserId: OTHER_ID, targetUsername: null }),
          entry({ id: 3, action: 'EXPORTACION_USUARIOS', targetUserId: null, targetUsername: null, detail: null }),
        ]),
      ]),
    );

    await screen.findByRole('table');
    const [withHandle, withoutHandle, withoutTarget] = bodyRows().map((cells) => cells[3]);
    expect(withHandle).toContain('@ana');
    expect(withHandle).toContain(USER_ID);
    expect(withoutHandle).toBe(OTHER_ID);
    expect(withoutTarget).toBe('—');
  });

  it('el motivo de un bloqueo decodifica las entidades HTML como texto, sin inyectar HTML, y sin detalle muestra "—"', async () => {
    const { container } = renderPage(
      backend([
        page([
          entry({ id: 1, action: 'BLOQUEO_USUARIO', detail: 'Spam &amp; acoso &lt;img src=x onerror=alert(1)&gt;' }),
          entry({ id: 2, action: 'DESBLOQUEO_USUARIO', detail: null }),
        ]),
      ]),
    );

    await screen.findByRole('table');
    expect(bodyRows().map((cells) => cells[4])).toEqual(['Spam & acoso <img src=x onerror=alert(1)>', '—']);
    expect(container.querySelector('img')).toBeNull();
  });

  it('el detalle de otra acción se muestra como texto, tal cual llega', async () => {
    const { container } = renderPage(
      backend([page([entry({ id: 1, action: 'ALTA_ADMINISTRADOR', detail: '<b>MODERATOR</b> &amp; x' })])]),
    );

    await screen.findByRole('table');
    expect(bodyRows()[0][4]).toBe('<b>MODERATOR</b> &amp; x');
    expect(container.querySelector('b')).toBeNull();
  });

  it('pagina con "Anterior" y "Siguiente", deshabilitados en los extremos y mientras carga', async () => {
    const pages = [
      page([entry({ id: 30, actorEmail: 'primera@udesa.edu.ar' })], { page: 0, totalElements: 41, totalPages: 3 }),
      page([entry({ id: 20, actorEmail: 'segunda@udesa.edu.ar' })], { page: 1, totalElements: 41, totalPages: 3 }),
      page([entry({ id: 10, actorEmail: 'tercera@udesa.edu.ar' })], { page: 2, totalElements: 41, totalPages: 3 }),
    ];
    // El primer pedido de la página 2 queda en vuelo hasta liberarlo.
    let releaseSecond!: () => void;
    const secondPending = new Promise<void>((resolve) => {
      releaseSecond = resolve;
    });
    let holdSecond = true;
    const authFetch = vi.fn(async (url: string) => {
      const requested = Number(new URL(url).searchParams.get('page'));
      if (requested === 1 && holdSecond) {
        holdSecond = false;
        await secondPending;
      }
      return json(200, pages[requested]);
    });
    const user = userEvent.setup();
    renderPage(authFetch);

    const pager = await screen.findByRole('navigation', { name: 'Paginación' });
    const previous = within(pager).getByRole('button', { name: 'Anterior' });
    const next = within(pager).getByRole('button', { name: 'Siguiente' });
    expect(await within(pager).findByText('Página 1 de 3')).toBeInTheDocument();
    expect(previous).toBeDisabled();
    expect(next).toBeEnabled();

    await user.click(next);
    expect(authFetch).toHaveBeenLastCalledWith(expect.stringMatching(/\?page=1$/));
    expect(previous).toBeDisabled();
    expect(next).toBeDisabled();
    await act(async () => releaseSecond());

    expect(await within(pager).findByText('Página 2 de 3')).toBeInTheDocument();
    expect(screen.getByText('segunda@udesa.edu.ar')).toBeInTheDocument();
    expect(previous).toBeEnabled();
    expect(next).toBeEnabled();

    await user.click(next);
    expect(await within(pager).findByText('Página 3 de 3')).toBeInTheDocument();
    expect(screen.getByText('tercera@udesa.edu.ar')).toBeInTheDocument();
    expect(previous).toBeEnabled();
    expect(next).toBeDisabled();

    await user.click(previous);
    expect(await within(pager).findByText('Página 2 de 3')).toBeInTheDocument();
    expect(authFetch).toHaveBeenLastCalledWith(expect.stringMatching(/\?page=1$/));
  });

  it('con una sola página los dos botones quedan deshabilitados', async () => {
    renderPage(backend([page([entry({})])]));

    const pager = await screen.findByRole('navigation', { name: 'Paginación' });
    expect(within(pager).getByText('Página 1 de 1')).toBeInTheDocument();
    expect(within(pager).getByRole('button', { name: 'Anterior' })).toBeDisabled();
    expect(within(pager).getByRole('button', { name: 'Siguiente' })).toBeDisabled();
  });

  it('sin registros muestra el estado vacío, sin tabla ni paginación', async () => {
    renderPage(backend([page([])]));

    expect(await screen.findByText('Todavía no hay acciones registradas.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Paginación' })).not.toBeInTheDocument();
  });

  it('es de solo lectura: la tabla no ofrece controles sobre los registros', async () => {
    renderPage(backend([page([entry({ id: 1 }), entry({ id: 2, action: 'ALTA_ADMINISTRADOR', detail: 'MODERATOR' })])]));

    const table = await screen.findByRole('table');
    expect(within(table).queryAllByRole('button')).toHaveLength(0);
    expect(within(table).queryAllByRole('link')).toHaveLength(0);
    expect(within(table).queryAllByRole('textbox')).toHaveLength(0);
    expect(within(table).queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: /editar|borrar|eliminar/i })).not.toBeInTheDocument();
  });

  it('con un 401 avisa que la sesión expiró', async () => {
    renderPage(vi.fn(async () => json(401, { error: 'Token inválido' })));

    expect(await screen.findByRole('alert')).toHaveTextContent('Tu sesión expiró. Volvé a iniciar sesión.');
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
  });

  it('con un 403 avisa que no tiene permiso, sin ofrecer reintentar', async () => {
    renderPage(vi.fn(async () => json(403, { error: 'Acceso denegado' })));

    expect(await screen.findByRole('alert')).toHaveTextContent('No tenés permiso para ver el registro de auditoría.');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
  });

  it('con otro error del backend muestra un mensaje genérico para reintentar', async () => {
    renderPage(vi.fn(async () => json(503, { error: 'Base de datos no disponible' })));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No se pudo cargar el registro de auditoría. Intentá de nuevo.');
    expect(alert).not.toHaveTextContent('Base de datos no disponible');
  });

  it('sin conexión muestra el mismo mensaje genérico', async () => {
    renderPage(vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se pudo cargar el registro de auditoría. Intentá de nuevo.',
    );
  });

  it('si falla la primera carga, "Reintentar" vuelve a pedir la misma página', async () => {
    let failures = 1;
    const authFetch = vi.fn(async () => {
      if (failures > 0) {
        failures -= 1;
        return json(500, {});
      }
      return json(200, page([entry({ actorEmail: 'primera@udesa.edu.ar' })]));
    });
    const user = userEvent.setup();
    renderPage(authFetch);

    expect(await screen.findByRole('alert')).toHaveTextContent(/intentá de nuevo/i);
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('primera@udesa.edu.ar')).toBeInTheDocument();
    expect(authFetch).toHaveBeenCalledTimes(2);
    expect(authFetch).toHaveBeenLastCalledWith(expect.stringMatching(/\?page=0$/));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
  });

  it('con la entrada pública mal configurada avisa que reintentar no lo resuelve', async () => {
    vi.stubEnv('VITE_GATEWAY_URL', '');
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const authFetch = vi.fn();
    renderPage(authFetch);

    expect(await screen.findByRole('alert')).toHaveTextContent(/mal configurado.*reintentar no lo va a resolver/i);
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
    expect(consoleError).toHaveBeenCalled();
    expect(authFetch).not.toHaveBeenCalled();
  });

  it('si falla el cambio de página no deja la página anterior y "Reintentar" pide la que falló', async () => {
    const pages = [
      page([entry({ id: 30, actorEmail: 'primera@udesa.edu.ar' })], { page: 0, totalElements: 21, totalPages: 2 }),
      page([entry({ id: 10, actorEmail: 'segunda@udesa.edu.ar' })], { page: 1, totalElements: 21, totalPages: 2 }),
    ];
    let failures = 1;
    const authFetch = vi.fn(async (url: string) => {
      const requested = Number(new URL(url).searchParams.get('page'));
      if (requested === 1 && failures > 0) {
        failures -= 1;
        return json(500, {});
      }
      return json(200, pages[requested]);
    });
    const user = userEvent.setup();
    renderPage(authFetch);

    const pager = await screen.findByRole('navigation', { name: 'Paginación' });
    await within(pager).findByText('Página 1 de 2');
    await user.click(within(pager).getByRole('button', { name: 'Siguiente' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/intentá de nuevo/i);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Paginación' })).not.toBeInTheDocument();
    expect(screen.queryByText('primera@udesa.edu.ar')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(authFetch).toHaveBeenLastCalledWith(expect.stringMatching(/\?page=1$/));

    const retried = await screen.findByRole('navigation', { name: 'Paginación' });
    expect(within(retried).getByText('Página 2 de 2')).toBeInTheDocument();
    expect(screen.getByText('segunda@udesa.edu.ar')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
