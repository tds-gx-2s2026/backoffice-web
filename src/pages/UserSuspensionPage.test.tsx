import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as adminUsersClient from '../api/adminUsersClient';
import { AdminApiError, type AdminUser } from '../api/adminUsersClient';
import { GatewayConfigError } from '../api/authClient';
import { AuthContextTestProvider } from '../auth/AuthContextTestProvider';
import type { Session } from '../auth/useAuth';
import { UserSuspensionPage } from './UserSuspensionPage';

const session: Session = {
  accessToken: 'access-jwt',
  refreshToken: 'r',
  claims: { sub: 'admin-id', role: 'MODERATOR', sid: 's1' },
};

const USER_ID = '6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b';

const activeUser: AdminUser = {
  id: USER_ID,
  // Identity guarda el handle con la @ (`^@[A-Za-z0-9_]{3,14}$`).
  username: '@ana',
  email: 'ana@udesa.edu.ar',
  displayName: 'Ana',
  role: 'USER',
  status: 'ACTIVE',
  suspensionReason: null,
  suspendedAt: null,
  suspendedBy: null,
};

const suspendedUser: AdminUser = {
  ...activeUser,
  status: 'SUSPENDED',
  suspensionReason: 'Spam reiterado',
  suspendedAt: '2026-09-27T20:00:00Z',
  suspendedBy: 'admin-id',
};

function renderPage(onLogout?: () => void) {
  return render(
    <AuthContextTestProvider session={session} onLogout={onLogout}>
      <MemoryRouter>
        <UserSuspensionPage />
      </MemoryRouter>
    </AuthContextTestProvider>,
  );
}

async function search(user: ReturnType<typeof userEvent.setup>, query: string) {
  await user.type(screen.getByLabelText(/id, email o handle/i), query);
  await user.click(screen.getByRole('button', { name: /buscar/i }));
}

describe('UserSuspensionPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('busca la cuenta con la query recortada y el token de la sesión, y muestra sus datos', async () => {
    const lookup = vi.spyOn(adminUsersClient, 'lookupUser').mockResolvedValue(activeUser);
    const user = userEvent.setup();
    renderPage();

    await search(user, '  @ana  ');

    expect(lookup).toHaveBeenCalledWith('access-jwt', '@ana');
    expect(await screen.findByRole('heading', { name: '@ana' })).toBeInTheDocument();
    expect(screen.getByText('ana@udesa.edu.ar')).toBeInTheDocument();
    expect(screen.getByText(/activa/i)).toBeInTheDocument();
  });

  it('decodifica las entidades HTML con las que Identity guarda los textos libres', async () => {
    vi.spyOn(adminUsersClient, 'lookupUser').mockResolvedValue({
      ...suspendedUser,
      displayName: 'Ana &amp; Co',
      suspensionReason: 'Spam &amp; acoso &lt;script&gt;',
    });
    const user = userEvent.setup();
    renderPage();

    await search(user, '@ana');

    expect(await screen.findByText('Spam & acoso <script>')).toBeInTheDocument();
    expect(screen.getByText('Ana & Co')).toBeInTheDocument();
  });

  it('una búsqueda sin resultados muestra que no existe la cuenta', async () => {
    vi.spyOn(adminUsersClient, 'lookupUser').mockRejectedValue(
      new AdminApiError(404, 'Usuario no encontrado'),
    );
    const user = userEvent.setup();
    renderPage();

    await search(user, 'nadie@udesa.edu.ar');

    expect(await screen.findByRole('alert')).toHaveTextContent(/no se encontró ninguna cuenta/i);
  });

  it('CA.1: sin motivo (o con solo espacios) no se puede bloquear', async () => {
    vi.spyOn(adminUsersClient, 'lookupUser').mockResolvedValue(activeUser);
    const suspend = vi.spyOn(adminUsersClient, 'suspendUser');
    const user = userEvent.setup();
    renderPage();

    await search(user, '@ana');
    const block = await screen.findByRole('button', { name: /bloquear usuario/i });
    expect(block).toBeDisabled();

    await user.type(screen.getByLabelText(/motivo del bloqueo/i), '   ');
    expect(block).toBeDisabled();
    expect(suspend).not.toHaveBeenCalled();
  });

  it('el motivo admite como máximo 500 caracteres, como el backend', async () => {
    vi.spyOn(adminUsersClient, 'lookupUser').mockResolvedValue(activeUser);
    const user = userEvent.setup();
    renderPage();

    await search(user, '@ana');

    expect(await screen.findByLabelText(/motivo del bloqueo/i)).toHaveAttribute('maxLength', '500');
  });

  it('pide confirmación antes de bloquear y cancelar no manda nada', async () => {
    vi.spyOn(adminUsersClient, 'lookupUser').mockResolvedValue(activeUser);
    const suspend = vi.spyOn(adminUsersClient, 'suspendUser');
    const user = userEvent.setup();
    renderPage();

    await search(user, '@ana');
    await user.type(await screen.findByLabelText(/motivo del bloqueo/i), 'Spam reiterado');
    await user.click(screen.getByRole('button', { name: /bloquear usuario/i }));

    expect(screen.getByText(/va a perder el acceso de inmediato/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /cancelar/i }));

    expect(suspend).not.toHaveBeenCalled();
    expect(screen.queryByText(/va a perder el acceso de inmediato/i)).not.toBeInTheDocument();
  });

  it('al confirmar bloquea con el motivo recortado y muestra la cuenta bloqueada', async () => {
    vi.spyOn(adminUsersClient, 'lookupUser').mockResolvedValue(activeUser);
    const suspend = vi.spyOn(adminUsersClient, 'suspendUser').mockResolvedValue(suspendedUser);
    const user = userEvent.setup();
    renderPage();

    await search(user, '@ana');
    await user.type(await screen.findByLabelText(/motivo del bloqueo/i), '  Spam reiterado  ');
    await user.click(screen.getByRole('button', { name: /bloquear usuario/i }));
    await user.click(screen.getByRole('button', { name: /confirmar bloqueo/i }));

    expect(suspend).toHaveBeenCalledWith('access-jwt', USER_ID, 'Spam reiterado');
    expect(await screen.findByRole('status')).toHaveTextContent(/@ana quedó bloqueada/i);
    expect(screen.getByText(/bloqueada/i, { selector: 'dd' })).toBeInTheDocument();
    expect(screen.getByText('Spam reiterado')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /reactivar cuenta/i })).toBeInTheDocument();
  });

  it('403 del backend se muestra como falta de permiso, con el motivo que da', async () => {
    vi.spyOn(adminUsersClient, 'lookupUser').mockResolvedValue({ ...activeUser, role: 'SUPERADMIN' });
    vi.spyOn(adminUsersClient, 'suspendUser').mockRejectedValue(
      new AdminApiError(403, 'No podés actuar sobre esta cuenta'),
    );
    const user = userEvent.setup();
    renderPage();

    await search(user, '@ana');
    await user.type(await screen.findByLabelText(/motivo del bloqueo/i), 'motivo');
    await user.click(screen.getByRole('button', { name: /bloquear usuario/i }));
    await user.click(screen.getByRole('button', { name: /confirmar bloqueo/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/no tenés permiso/i);
    expect(alert).toHaveTextContent('No podés actuar sobre esta cuenta');
  });

  it('409 (ya bloqueada) muestra el mensaje del backend', async () => {
    vi.spyOn(adminUsersClient, 'lookupUser').mockResolvedValue(activeUser);
    vi.spyOn(adminUsersClient, 'suspendUser').mockRejectedValue(
      new AdminApiError(409, 'La cuenta ya está suspendida'),
    );
    const user = userEvent.setup();
    renderPage();

    await search(user, '@ana');
    await user.type(await screen.findByLabelText(/motivo del bloqueo/i), 'motivo');
    await user.click(screen.getByRole('button', { name: /bloquear usuario/i }));
    await user.click(screen.getByRole('button', { name: /confirmar bloqueo/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('La cuenta ya está suspendida');
  });

  it('401 (sesión vencida o revocada) cierra la sesión del backoffice', async () => {
    vi.spyOn(adminUsersClient, 'lookupUser').mockRejectedValue(
      new AdminApiError(401, 'Token de acceso inválido'),
    );
    const onLogout = vi.fn();
    const user = userEvent.setup();
    renderPage(onLogout);

    await search(user, '@ana');

    await vi.waitFor(() => expect(onLogout).toHaveBeenCalledOnce());
  });

  it('una falla de red muestra un error genérico', async () => {
    vi.spyOn(adminUsersClient, 'lookupUser').mockRejectedValue(new TypeError('Failed to fetch'));
    const user = userEvent.setup();
    renderPage();

    await search(user, '@ana');

    expect(await screen.findByRole('alert')).toHaveTextContent(/no se pudo conectar/i);
  });

  it('un error de configuración del Gateway se distingue de una caída', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(adminUsersClient, 'lookupUser').mockRejectedValue(new GatewayConfigError('mal'));
    const user = userEvent.setup();
    renderPage();

    await search(user, '@ana');

    expect(await screen.findByRole('alert')).toHaveTextContent(/mal configurado/i);
  });

  it('una cuenta bloqueada muestra el motivo y se puede reactivar tras confirmar', async () => {
    vi.spyOn(adminUsersClient, 'lookupUser').mockResolvedValue(suspendedUser);
    const reactivate = vi
      .spyOn(adminUsersClient, 'reactivateUser')
      .mockResolvedValue({ ...suspendedUser, status: 'ACTIVE' });
    const user = userEvent.setup();
    renderPage();

    await search(user, '@ana');
    expect(await screen.findByText('Spam reiterado')).toBeInTheDocument();
    expect(screen.queryByLabelText(/motivo del bloqueo/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /reactivar cuenta/i }));
    await user.click(screen.getByRole('button', { name: /confirmar reactivación/i }));

    expect(reactivate).toHaveBeenCalledWith('access-jwt', USER_ID);
    expect(await screen.findByRole('status')).toHaveTextContent(/@ana quedó reactivada/i);
    expect(screen.getByRole('button', { name: /bloquear usuario/i })).toBeInTheDocument();
  });

  it('mientras se bloquea, el botón de confirmar queda deshabilitado (sin doble envío)', async () => {
    vi.spyOn(adminUsersClient, 'lookupUser').mockResolvedValue(activeUser);
    const suspend = vi
      .spyOn(adminUsersClient, 'suspendUser')
      .mockReturnValue(new Promise(() => {}));
    const user = userEvent.setup();
    renderPage();

    await search(user, '@ana');
    await user.type(await screen.findByLabelText(/motivo del bloqueo/i), 'motivo');
    await user.click(screen.getByRole('button', { name: /bloquear usuario/i }));
    const confirm = screen.getByRole('button', { name: /confirmar bloqueo/i });
    await user.click(confirm);
    await user.click(confirm);

    expect(confirm).toBeDisabled();
    expect(suspend).toHaveBeenCalledOnce();
  });
});
