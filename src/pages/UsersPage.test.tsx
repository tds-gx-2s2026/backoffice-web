import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import * as adminUsersClient from '../api/adminUsersClient';
import {
  AdminApiError,
  type AdminUser,
  type AdminUserDetail,
  type AdminUserPage,
  type AdminUserSummary,
} from '../api/adminUsersClient';
import { GatewayConfigError } from '../api/authClient';
import { AuthContextTestProvider } from '../auth/AuthContextTestProvider';
import type { Session } from '../auth/useAuth';
import { formatDateTime } from '../utils/formatDate';
import { UsersPage } from './UsersPage';

const session: Session = {
  accessToken: 'access-jwt',
  refreshToken: 'r',
  claims: { sub: 'admin-id', role: 'MODERATOR', sid: 's1' },
};

const USER_ID = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';

const summary: AdminUserSummary = {
  id: USER_ID,
  // Identity guarda el handle con la @ (`^@[A-Za-z0-9_]{3,14}$`).
  username: '@ana',
  email: 'ana@udesa.edu.ar',
  displayName: 'Ana',
  role: 'USER',
  status: 'ACTIVE',
  createdAt: '2026-08-13T15:04:05Z',
  lastLoginAt: '2026-11-20T18:30:00Z',
};

const activeUser: AdminUserDetail = {
  id: USER_ID,
  username: '@ana',
  email: 'ana@udesa.edu.ar',
  displayName: 'Ana',
  role: 'USER',
  status: 'ACTIVE',
  suspensionReason: null,
  suspendedAt: null,
  suspendedBy: null,
  createdAt: '2026-08-13T15:04:05Z',
  followersCount: 7,
  postsCount: 12,
};

const suspendedUser: AdminUserDetail = {
  ...activeUser,
  status: 'SUSPENDED',
  suspensionReason: 'Spam reiterado',
  suspendedAt: '2026-09-27T20:00:00Z',
  suspendedBy: 'admin-id',
};

/** Respuesta de suspend/reactivate: `AdminUserResponse`, sin fecha de registro ni contadores. */
function actionResult(detail: AdminUserDetail): AdminUser {
  const { createdAt: _createdAt, followersCount: _followers, postsCount: _posts, ...user } = detail;
  return user;
}

function pageOf(items: AdminUserSummary[], overrides: Partial<AdminUserPage> = {}): AdminUserPage {
  return { items, page: 0, size: 20, totalElements: items.length, totalPages: items.length ? 1 : 0, ...overrides };
}

function renderPage() {
  return render(
    <AuthContextTestProvider session={session}>
      <MemoryRouter>
        <UsersPage />
      </MemoryRouter>
    </AuthContextTestProvider>,
  );
}

async function search(user: ReturnType<typeof userEvent.setup>, query: string) {
  const input = screen.getByLabelText(/email, handle o id/i);
  await user.clear(input);
  await user.type(input, query);
  await user.click(screen.getByRole('button', { name: /^buscar$/i }));
}

/** Abre el detalle de la fila de @ana. */
async function openDetail(user: ReturnType<typeof userEvent.setup>, detail: AdminUserDetail) {
  vi.spyOn(adminUsersClient, 'getUserDetail').mockResolvedValue(detail);
  await user.click(await screen.findByRole('button', { name: `Ver detalle de ${detail.username}` }));
  return screen.findByRole('region', { name: /detalle de la cuenta/i });
}

describe('UsersPage', () => {
  let searchUsers: MockInstance<typeof adminUsersClient.searchUsers>;

  beforeEach(() => {
    searchUsers = vi.spyOn(adminUsersClient, 'searchUsers').mockResolvedValue(pageOf([summary]));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // --- buscador y tabla (#53/#161) ---

  it('muestra un indicador de carga inicial hasta recibir resultados', async () => {
    let resolveSearch!: (page: AdminUserPage) => void;
    searchUsers.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveSearch = resolve;
      }),
    );
    renderPage();

    expect(screen.getByText('Cargando cuentas…')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();

    resolveSearch(pageOf([summary]));
    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.queryByText('Cargando cuentas…')).not.toBeInTheDocument();
  });

  it('al entrar lista todas las cuentas desde la primera página', async () => {
    renderPage();

    const table = await screen.findByRole('table');
    expect(searchUsers).toHaveBeenCalledWith(expect.any(Function), { query: '', page: 0 });
    const row = within(table).getByRole('row', { name: /@ana/ });
    expect(within(row).getByText('ana@udesa.edu.ar')).toBeInTheDocument();
    expect(within(row).getByText('Activa')).toBeInTheDocument();
    expect(within(row).getByText('13/8/26')).toBeInTheDocument();
  });

  // --- última conexión (#58/#173) ---

  it('CA.2 de #58: la tabla muestra la fecha y hora del último login de cada cuenta', async () => {
    renderPage();

    const table = await screen.findByRole('table');
    expect(within(table).getByRole('columnheader', { name: 'Última conexión' })).toBeInTheDocument();
    const row = within(table).getByRole('row', { name: /@ana/ });
    expect(within(row).getByText(formatDateTime('2026-11-20T18:30:00Z'))).toBeInTheDocument();
  });

  it('una cuenta que nunca inició sesión dice "Nunca" en la última conexión', async () => {
    searchUsers.mockResolvedValue(pageOf([{ ...summary, lastLoginAt: null }]));
    renderPage();

    const row = within(await screen.findByRole('table')).getByRole('row', { name: /@ana/ });
    expect(within(row).getByText('Nunca')).toBeInTheDocument();
  });

  it('si Identity no manda lastLoginAt (anterior a #172) muestra "—" y no "Nunca"', async () => {
    const withoutLastLogin: AdminUserSummary = { ...summary };
    delete withoutLastLogin.lastLoginAt;
    searchUsers.mockResolvedValue(pageOf([withoutLastLogin]));
    renderPage();

    const row = within(await screen.findByRole('table')).getByRole('row', { name: /@ana/ });
    expect(within(row).getByText('—')).toBeInTheDocument();
    expect(within(row).queryByText('Nunca')).not.toBeInTheDocument();
  });

  it('una última conexión que no se puede interpretar se muestra tal cual', async () => {
    searchUsers.mockResolvedValue(pageOf([{ ...summary, lastLoginAt: 'no-es-fecha' }]));
    renderPage();

    const row = within(await screen.findByRole('table')).getByRole('row', { name: /@ana/ });
    expect(within(row).getByText('no-es-fecha')).toBeInTheDocument();
  });

  it('CA.2: busca con el texto recortado y vuelve a la primera página', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('table');

    await search(user, '  ana  ');

    expect(searchUsers).toHaveBeenLastCalledWith(expect.any(Function), { query: 'ana', page: 0 });
  });

  it('una búsqueda sin resultados lo dice en vez de mostrar una tabla vacía', async () => {
    searchUsers.mockResolvedValue(pageOf([]));
    renderPage();

    expect(await screen.findByText(/ninguna cuenta coincide/i)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('CA.3: pagina con Anterior y Siguiente y muestra el total', async () => {
    searchUsers.mockResolvedValueOnce(pageOf([summary], { page: 0, totalElements: 41, totalPages: 3 }));
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText(/página 1 de 3 · 41 usuarios/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /anterior/i })).toBeDisabled();

    searchUsers.mockResolvedValueOnce(pageOf([summary], { page: 1, totalElements: 41, totalPages: 3 }));
    await user.click(screen.getByRole('button', { name: /siguiente/i }));

    expect(searchUsers).toHaveBeenLastCalledWith(expect.any(Function), { query: '', page: 1 });
    expect(await screen.findByText(/página 2 de 3/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /anterior/i })).toBeEnabled();
  });

  it('en la última página Siguiente queda deshabilitado', async () => {
    searchUsers.mockResolvedValue(pageOf([summary], { page: 2, totalElements: 41, totalPages: 3 }));
    renderPage();

    expect(await screen.findByText(/página 3 de 3/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /siguiente/i })).toBeDisabled();
  });

  it('la paginación conserva el texto que se buscó, no el que se está escribiendo', async () => {
    searchUsers.mockResolvedValue(pageOf([summary], { totalElements: 41, totalPages: 3 }));
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('table');

    await search(user, 'ana');
    await user.type(screen.getByLabelText(/email, handle o id/i), 'bel');
    await user.click(screen.getByRole('button', { name: /siguiente/i }));

    expect(searchUsers).toHaveBeenLastCalledWith(expect.any(Function), { query: 'ana', page: 1 });
  });

  it('muestra los estados En revisión y Bloqueada con su etiqueta', async () => {
    searchUsers.mockResolvedValue(
      pageOf([
        { ...summary, status: 'UNDER_REVIEW' },
        { ...summary, id: 'otro', username: '@beto', status: 'SUSPENDED' },
      ]),
    );
    renderPage();

    expect(await screen.findByText('En revisión')).toBeInTheDocument();
    expect(screen.getByText('Bloqueada')).toBeInTheDocument();
  });

  it('un error al buscar se muestra y no deja una tabla vieja', async () => {
    searchUsers.mockRejectedValue(new AdminApiError(400, 'Búsqueda de usuarios inválida'));
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('Búsqueda de usuarios inválida');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  // --- panel de detalle (CA.1) ---

  it('CA.1: el detalle muestra estado, fecha de registro, seguidores y posts', async () => {
    const getUserDetail = vi.spyOn(adminUsersClient, 'getUserDetail').mockResolvedValue(activeUser);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Ver detalle de @ana' }));
    const panel = await screen.findByRole('region', { name: /detalle de la cuenta/i });

    expect(getUserDetail).toHaveBeenCalledWith(expect.any(Function), USER_ID);
    expect(within(panel).getByRole('heading', { name: '@ana' })).toBeInTheDocument();
    expect(within(panel).getByText('Activa')).toBeInTheDocument();
    expect(within(panel).getByText('13/8/26')).toBeInTheDocument();
    expect(within(panel).getByText('7')).toBeInTheDocument();
    expect(within(panel).getByText('12')).toBeInTheDocument();
  });

  it('un contador que no llegó se muestra como No disponible', async () => {
    const user = userEvent.setup();
    renderPage();

    const panel = await openDetail(user, { ...activeUser, followersCount: null, postsCount: 0 });

    expect(within(panel).getByText('No disponible')).toBeInTheDocument();
    expect(within(panel).getByText('0')).toBeInTheDocument();
  });

  it('una cuenta que ya no existe al abrir el detalle avisa sin romper la tabla', async () => {
    vi.spyOn(adminUsersClient, 'getUserDetail').mockRejectedValue(new AdminApiError(404, 'Usuario no encontrado'));
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Ver detalle de @ana' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/la cuenta ya no existe/i);
    expect(screen.getByRole('table')).toBeInTheDocument();
  });

  it('decodifica las entidades HTML con las que Identity guarda los textos libres', async () => {
    const user = userEvent.setup();
    renderPage();

    const panel = await openDetail(user, {
      ...suspendedUser,
      displayName: 'Ana &amp; Co',
      suspensionReason: 'Spam &amp; acoso &lt;script&gt;',
    });

    expect(within(panel).getByText('Spam & acoso <script>')).toBeInTheDocument();
    expect(within(panel).getByText('Ana & Co')).toBeInTheDocument();
  });

  // --- bloqueo desde el detalle (#54) ---

  it('CA.1 de #54: sin motivo (o con solo espacios) no se puede bloquear', async () => {
    const suspend = vi.spyOn(adminUsersClient, 'suspendUser');
    const user = userEvent.setup();
    renderPage();

    const panel = await openDetail(user, activeUser);
    const block = within(panel).getByRole('button', { name: /bloquear usuario/i });
    expect(block).toBeDisabled();

    await user.type(within(panel).getByLabelText(/motivo del bloqueo/i), '   ');
    expect(block).toBeDisabled();
    expect(suspend).not.toHaveBeenCalled();
  });

  it('el motivo admite como máximo 500 caracteres, como el backend', async () => {
    const user = userEvent.setup();
    renderPage();

    const panel = await openDetail(user, activeUser);

    expect(within(panel).getByLabelText(/motivo del bloqueo/i)).toHaveAttribute('maxLength', '500');
  });

  it('pide confirmación antes de bloquear y cancelar no manda nada', async () => {
    const suspend = vi.spyOn(adminUsersClient, 'suspendUser');
    const user = userEvent.setup();
    renderPage();

    const panel = await openDetail(user, activeUser);
    await user.type(within(panel).getByLabelText(/motivo del bloqueo/i), 'Spam reiterado');
    await user.click(within(panel).getByRole('button', { name: /bloquear usuario/i }));

    expect(within(panel).getByText(/va a perder el acceso de inmediato/i)).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: /cancelar/i }));

    expect(suspend).not.toHaveBeenCalled();
    expect(within(panel).queryByText(/va a perder el acceso de inmediato/i)).not.toBeInTheDocument();
  });

  it('al confirmar bloquea con el motivo recortado, conserva los contadores y actualiza la fila', async () => {
    const suspend = vi.spyOn(adminUsersClient, 'suspendUser').mockResolvedValue(actionResult(suspendedUser));
    const user = userEvent.setup();
    renderPage();

    const panel = await openDetail(user, activeUser);
    await user.type(within(panel).getByLabelText(/motivo del bloqueo/i), '  Spam reiterado  ');
    await user.click(within(panel).getByRole('button', { name: /bloquear usuario/i }));
    await user.click(within(panel).getByRole('button', { name: /confirmar bloqueo/i }));

    expect(suspend).toHaveBeenCalledWith(expect.any(Function), USER_ID, 'Spam reiterado');
    expect(await screen.findByRole('status')).toHaveTextContent(/@ana quedó bloqueada/i);
    expect(within(panel).getByText('Bloqueada', { selector: 'dd' })).toBeInTheDocument();
    expect(within(panel).getByText('Spam reiterado')).toBeInTheDocument();
    expect(within(panel).getByText('7')).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: /reactivar cuenta/i })).toBeInTheDocument();
    const row = within(screen.getByRole('table')).getByRole('row', { name: /@ana/ });
    expect(within(row).getByText('Bloqueada')).toBeInTheDocument();
  });

  it('403 del backend se muestra como falta de permiso, con el motivo que da', async () => {
    vi.spyOn(adminUsersClient, 'suspendUser').mockRejectedValue(
      new AdminApiError(403, 'No podés actuar sobre esta cuenta'),
    );
    const user = userEvent.setup();
    renderPage();

    const panel = await openDetail(user, { ...activeUser, role: 'SUPERADMIN' });
    await user.type(within(panel).getByLabelText(/motivo del bloqueo/i), 'motivo');
    await user.click(within(panel).getByRole('button', { name: /bloquear usuario/i }));
    await user.click(within(panel).getByRole('button', { name: /confirmar bloqueo/i }));

    const alert = await within(panel).findByRole('alert');
    expect(alert).toHaveTextContent(/no tenés permiso/i);
    expect(alert).toHaveTextContent('No podés actuar sobre esta cuenta');
  });

  it('409 (ya bloqueada) muestra el mensaje del backend', async () => {
    vi.spyOn(adminUsersClient, 'suspendUser').mockRejectedValue(
      new AdminApiError(409, 'La cuenta ya está suspendida'),
    );
    const user = userEvent.setup();
    renderPage();

    const panel = await openDetail(user, activeUser);
    await user.type(within(panel).getByLabelText(/motivo del bloqueo/i), 'motivo');
    await user.click(within(panel).getByRole('button', { name: /bloquear usuario/i }));
    await user.click(within(panel).getByRole('button', { name: /confirmar bloqueo/i }));

    expect(await within(panel).findByRole('alert')).toHaveTextContent('La cuenta ya está suspendida');
  });

  it('una cuenta bloqueada muestra el motivo y se puede reactivar tras confirmar', async () => {
    const reactivate = vi
      .spyOn(adminUsersClient, 'reactivateUser')
      .mockResolvedValue(actionResult({ ...suspendedUser, status: 'ACTIVE' }));
    const user = userEvent.setup();
    renderPage();

    const panel = await openDetail(user, suspendedUser);
    expect(within(panel).getByText('Spam reiterado')).toBeInTheDocument();
    expect(within(panel).queryByLabelText(/motivo del bloqueo/i)).not.toBeInTheDocument();

    await user.click(within(panel).getByRole('button', { name: /reactivar cuenta/i }));
    await user.click(within(panel).getByRole('button', { name: /confirmar reactivación/i }));

    expect(reactivate).toHaveBeenCalledWith(expect.any(Function), USER_ID);
    expect(await screen.findByRole('status')).toHaveTextContent(/@ana quedó reactivada/i);
    expect(within(panel).getByRole('button', { name: /bloquear usuario/i })).toBeInTheDocument();
  });

  it('una cuenta en revisión no ofrece acciones de bloqueo hasta que se resuelva la denuncia', async () => {
    const user = userEvent.setup();
    renderPage();

    const panel = await openDetail(user, { ...activeUser, status: 'UNDER_REVIEW' });

    expect(within(panel).getByText('En revisión')).toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: /bloquear usuario/i })).not.toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: /reactivar cuenta/i })).not.toBeInTheDocument();
  });

  it('mientras se bloquea, el botón de confirmar queda deshabilitado (sin doble envío)', async () => {
    const suspend = vi.spyOn(adminUsersClient, 'suspendUser').mockReturnValue(new Promise(() => {}));
    const user = userEvent.setup();
    renderPage();

    const panel = await openDetail(user, activeUser);
    await user.type(within(panel).getByLabelText(/motivo del bloqueo/i), 'motivo');
    await user.click(within(panel).getByRole('button', { name: /bloquear usuario/i }));
    const confirm = within(panel).getByRole('button', { name: /confirmar bloqueo/i });
    await user.click(confirm);
    await user.click(confirm);

    expect(confirm).toBeDisabled();
    expect(suspend).toHaveBeenCalledOnce();
  });

  // --- review de backoffice-web#15 ---

  it('1. si dos detalles llegan fuera de orden, queda el último que se pidió', async () => {
    searchUsers.mockResolvedValue(pageOf([summary, { ...summary, id: 'beto-id', username: '@beto' }]));
    let resolveAna: (detail: AdminUserDetail) => void = () => {};
    vi.spyOn(adminUsersClient, 'getUserDetail').mockImplementation((_fetch, id) =>
      id === USER_ID
        ? new Promise((resolve) => {
            resolveAna = resolve;
          })
        : Promise.resolve({ ...activeUser, id: 'beto-id', username: '@beto' }),
    );
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Ver detalle de @ana' }));
    await user.click(screen.getByRole('button', { name: 'Ver detalle de @beto' }));
    const panel = await screen.findByRole('region', { name: /detalle de la cuenta/i });
    resolveAna(activeUser);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(within(panel).getByRole('heading', { name: '@beto' })).toBeInTheDocument();
  });

  it('1. una búsqueda nueva descarta un detalle que todavía no llegó', async () => {
    let resolveAna: (detail: AdminUserDetail) => void = () => {};
    vi.spyOn(adminUsersClient, 'getUserDetail').mockReturnValue(
      new Promise((resolve) => {
        resolveAna = resolve;
      }),
    );
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole('button', { name: 'Ver detalle de @ana' }));
    await search(user, 'otra');
    resolveAna(activeUser);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(screen.queryByRole('region', { name: /detalle de la cuenta/i })).not.toBeInTheDocument();
  });

  it('2. volver a abrir el detalle de la misma cuenta reinicia el panel', async () => {
    const user = userEvent.setup();
    renderPage();

    const panel = await openDetail(user, activeUser);
    await user.type(within(panel).getByLabelText(/motivo del bloqueo/i), 'Spam');
    await user.click(within(panel).getByRole('button', { name: /bloquear usuario/i }));
    expect(within(panel).getByRole('button', { name: /confirmar bloqueo/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Ver detalle de @ana' }));

    const reloaded = await screen.findByRole('region', { name: /detalle de la cuenta/i });
    await waitFor(() =>
      expect(within(reloaded).queryByRole('button', { name: /confirmar bloqueo/i })).not.toBeInTheDocument(),
    );
    expect(within(reloaded).getByLabelText(/motivo del bloqueo/i)).toHaveValue('');
  });

  it('3. un UUID pegado en el buscador se manda tal cual (Identity busca por id)', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('table');

    await search(user, USER_ID);

    expect(searchUsers).toHaveBeenLastCalledWith(expect.any(Function), { query: USER_ID, page: 0 });
  });

  it('4. una página que quedó fuera de rango lo dice y Anterior lleva a la última que existe', async () => {
    searchUsers.mockResolvedValueOnce(pageOf([summary], { page: 2, totalElements: 61, totalPages: 4 }));
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('table');

    // Mientras se paginaba se borraron cuentas: quedan 2 páginas y se pidió la 4.
    searchUsers.mockResolvedValueOnce(pageOf([], { page: 3, totalElements: 21, totalPages: 2 }));
    await user.click(screen.getByRole('button', { name: /siguiente/i }));

    expect(await screen.findByText(/esta página ya no tiene resultados/i)).toBeInTheDocument();
    expect(screen.queryByText(/ninguna cuenta coincide/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/página \d+ de/i)).not.toBeInTheDocument();
    expect(screen.getByText('21 usuarios')).toBeInTheDocument();
    const previous = screen.getByRole('button', { name: /anterior/i });
    expect(previous).toBeEnabled();
    await user.click(previous);
    expect(searchUsers).toHaveBeenLastCalledWith(expect.any(Function), { query: '', page: 1 });
  });

  it('5. un error al cambiar de página conserva la tabla y reintenta la misma página', async () => {
    searchUsers.mockResolvedValueOnce(pageOf([summary], { page: 0, totalElements: 41, totalPages: 3 }));
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('table');
    await user.type(screen.getByLabelText(/email, handle o id/i), 'escribiendo');

    searchUsers.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await user.click(screen.getByRole('button', { name: /siguiente/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/no se pudo conectar/i);
    expect(screen.getByRole('table')).toBeInTheDocument();

    searchUsers.mockResolvedValueOnce(pageOf([summary], { page: 1, totalElements: 41, totalPages: 3 }));
    await user.click(screen.getByRole('button', { name: /reintentar/i }));

    expect(searchUsers).toHaveBeenLastCalledWith(expect.any(Function), { query: '', page: 1 });
    expect(await screen.findByText(/página 2 de 3/i)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('5. el error no queda en pantalla mientras se reintenta, y cambiar de página limpia el del detalle', async () => {
    searchUsers.mockResolvedValueOnce(pageOf([summary], { page: 0, totalElements: 41, totalPages: 3 }));
    const user = userEvent.setup();
    renderPage();
    await screen.findByRole('table');

    vi.spyOn(adminUsersClient, 'getUserDetail').mockRejectedValue(new AdminApiError(404, 'No existe'));
    await user.click(screen.getByRole('button', { name: 'Ver detalle de @ana' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();

    searchUsers.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await user.click(screen.getByRole('button', { name: /siguiente/i }));
    // Queda solo el error de la búsqueda: el del detalle se limpió al cambiar de página.
    expect(await screen.findByRole('alert')).toHaveTextContent(/no se pudo conectar/i);

    searchUsers.mockReturnValueOnce(new Promise(() => {}));
    await user.click(screen.getByRole('button', { name: /reintentar/i }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('6. mientras carga el detalle se avisa y no se puede volver a pedir', async () => {
    const getUserDetail = vi.spyOn(adminUsersClient, 'getUserDetail').mockReturnValue(new Promise(() => {}));
    const user = userEvent.setup();
    renderPage();

    const button = await screen.findByRole('button', { name: 'Ver detalle de @ana' });
    await user.click(button);
    await user.click(button);

    expect(button).toBeDisabled();
    expect(button).toHaveTextContent(/cargando/i);
    expect(getUserDetail).toHaveBeenCalledOnce();
  });

  // --- errores generales ---

  it('401 después de que authFetch intentó renovar avisa que la sesión expiró', async () => {
    searchUsers.mockRejectedValue(new AdminApiError(401, 'Token de acceso inválido'));
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent(/tu sesión expiró/i);
  });

  it('una falla de red muestra un error genérico', async () => {
    searchUsers.mockRejectedValue(new TypeError('Failed to fetch'));
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent(/no se pudo conectar/i);
  });

  it('un 403 al buscar traduce un mensaje crudo y no ofrece Reintentar', async () => {
    searchUsers.mockRejectedValue(new AdminApiError(403, 'Forbidden'));
    renderPage();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('No tenés permiso para esta acción.');
    expect(alert).not.toHaveTextContent('Forbidden');
    expect(screen.queryByRole('button', { name: /reintentar/i })).not.toBeInTheDocument();
  });

  it('un error de configuración del Gateway se distingue de una caída', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    searchUsers.mockRejectedValue(new GatewayConfigError('mal'));
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent(/mal configurado/i);
  });
});
