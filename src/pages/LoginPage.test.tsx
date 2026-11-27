import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as authClient from '../api/authClient';
import { AuthProvider } from '../auth/AuthProvider';
import { AuthContextTestProvider } from '../auth/AuthContextTestProvider';
import { InvalidAccessTokenError } from '../auth/jwt';
import { LoginPage } from './LoginPage';

function fakeJwt(payload: Record<string, unknown>): string {
  const base64Url = (input: string) =>
    btoa(input).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${base64Url(JSON.stringify({ alg: 'HS256' }))}.${base64Url(JSON.stringify(payload))}.sig`;
}

function renderLoginPage() {
  return render(
    <AuthProvider>
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/" element={<p>Dashboard</p>} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  );
}

async function submitForm(user: ReturnType<typeof userEvent.setup>, identifier: string, password: string) {
  await user.type(screen.getByLabelText(/email o usuario/i), identifier);
  await user.type(screen.getByLabelText(/contraseña/i), password);
  await user.click(screen.getByRole('button', { name: /ingresar/i }));
}

describe('LoginPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('login exitoso navega al dashboard', async () => {
    vi.spyOn(authClient, 'adminLogin').mockResolvedValue({
      accessToken: fakeJwt({ sub: 'u1', role: 'MODERATOR', sid: 's1' }),
      refreshToken: 'refresh-tok',
      tokenType: 'Bearer',
      expiresIn: 900,
    });
    const user = userEvent.setup();
    renderLoginPage();

    await submitForm(user, 'mod@udesa.edu.ar', 'Password123');

    await waitFor(() => expect(screen.getByText('Dashboard')).toBeInTheDocument());
  });

  it('credenciales inválidas muestra el error y deja reintentar', async () => {
    vi.spyOn(authClient, 'adminLogin').mockRejectedValue(
      new authClient.AdminLoginError(401, 'Credenciales inválidas'),
    );
    const user = userEvent.setup();
    renderLoginPage();

    await submitForm(user, 'mod@udesa.edu.ar', 'mala');

    expect(await screen.findByRole('alert')).toHaveTextContent('Credenciales inválidas');
    expect(screen.getByRole('button', { name: /ingresar/i })).toBeEnabled();
  });

  it('usuario regular (403) muestra mensaje de acceso restringido', async () => {
    vi.spyOn(authClient, 'adminLogin').mockRejectedValue(
      new authClient.AdminLoginError(403, 'Acceso restringido a administradores'),
    );
    const user = userEvent.setup();
    renderLoginPage();

    await submitForm(user, 'ana@udesa.edu.ar', 'Password123');

    expect(await screen.findByRole('alert')).toHaveTextContent('Acceso restringido a administradores');
    expect(screen.getByRole('button', { name: /ingresar/i })).toBeEnabled();
  });

  it('cuenta bloqueada (423) muestra el mensaje y deshabilita el formulario', async () => {
    vi.spyOn(authClient, 'adminLogin').mockRejectedValue(
      new authClient.AdminLoginError(423, 'Cuenta bloqueada temporalmente. Reintentá en 30 minutos.'),
    );
    const user = userEvent.setup();
    renderLoginPage();

    await submitForm(user, 'mod@udesa.edu.ar', 'mala');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Cuenta bloqueada temporalmente. Reintentá en 30 minutos.',
    );
    expect(screen.getByRole('button', { name: /ingresar/i })).toBeDisabled();
    expect(screen.getByLabelText(/email o usuario/i)).toBeDisabled();
  });

  it('cuenta bloqueada se rehabilita sola al cumplirse lockedUntil (CA.3)', async () => {
    // Usa un lockedUntil real, a pocos ms, en vez de fake timers: la
    // combinación de fake timers + userEvent + React 19 se cuelga en este
    // entorno de test, y esperar un segundo real prueba el mismo código.
    // Se calcula al rechazar y no al armar el mock: en un runner lento tipear
    // el formulario puede tardar más que el bloqueo y llegaría ya vencido.
    vi.spyOn(authClient, 'adminLogin').mockImplementation(async () => {
      throw new authClient.AdminLoginError(
        423,
        'Cuenta bloqueada temporalmente. Reintentá en 30 minutos.',
        new Date(Date.now() + 1000).toISOString(),
      );
    });
    const user = userEvent.setup();
    renderLoginPage();

    await submitForm(user, 'mod@udesa.edu.ar', 'mala');

    expect(await screen.findByRole('alert')).toHaveTextContent('bloqueada');
    expect(screen.getByRole('button', { name: /ingresar/i })).toBeDisabled();

    await waitFor(() => expect(screen.getByRole('button', { name: /ingresar/i })).toBeEnabled(), {
      timeout: 3000,
    });

    expect(screen.getByLabelText(/email o usuario/i)).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('un error de configuración muestra un mensaje distinto al de conexión', async () => {
    vi.spyOn(authClient, 'adminLogin').mockRejectedValue(
      new authClient.GatewayConfigError('VITE_GATEWAY_URL debe ser una URL HTTP(S) terminada en /api.'),
    );
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    renderLoginPage();

    await submitForm(user, 'mod@udesa.edu.ar', 'Password123');

    // Reintentar no lo arregla: el mensaje no puede ser el genérico de red.
    expect(await screen.findByRole('alert')).toHaveTextContent(/mal configurado/i);
    expect(screen.getByRole('alert')).not.toHaveTextContent(/intentá de nuevo/i);
    expect(consoleError).toHaveBeenCalled();
  });

  it('mientras carga muestra estado de loading y deshabilita el botón', async () => {
    let resolveLogin: (value: authClient.TokenPair) => void = () => {};
    vi.spyOn(authClient, 'adminLogin').mockReturnValue(
      new Promise((resolve) => {
        resolveLogin = resolve;
      }),
    );
    const user = userEvent.setup();
    renderLoginPage();

    await submitForm(user, 'mod@udesa.edu.ar', 'Password123');

    expect(screen.getByRole('button', { name: /ingresando/i })).toBeDisabled();

    resolveLogin({
      accessToken: fakeJwt({ sub: 'u1', role: 'MODERATOR', sid: 's1' }),
      refreshToken: 'refresh-tok',
      tokenType: 'Bearer',
      expiresIn: 900,
    });
    await waitFor(() => expect(screen.getByText('Dashboard')).toBeInTheDocument());
  });

  it('cuenta bloqueada con lockedUntil dice a qué hora se habilita', async () => {
    const lockedUntil = new Date(Date.now() + 30 * 60_000).toISOString();
    vi.spyOn(authClient, 'adminLogin').mockRejectedValue(
      new authClient.AdminLoginError(423, 'Cuenta bloqueada temporalmente.', lockedUntil),
    );
    const user = userEvent.setup();
    renderLoginPage();

    await submitForm(user, 'mod@udesa.edu.ar', 'mala');

    const hora = new Date(lockedUntil).toLocaleTimeString('es-AR', {
      hour: '2-digit',
      minute: '2-digit',
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(`a las ${hora}`);
  });

  it('un token ilegible no se muestra como problema de conexión', async () => {
    vi.spyOn(authClient, 'adminLogin').mockResolvedValue({
      accessToken: 'no-es-un-jwt',
      refreshToken: 'refresh-tok',
      tokenType: 'Bearer',
      expiresIn: 900,
    });
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const user = userEvent.setup();
    renderLoginPage();

    await submitForm(user, 'mod@udesa.edu.ar', 'Password123');

    expect(await screen.findByRole('alert')).toHaveTextContent(/respondió algo inesperado/i);
    expect(screen.queryByText('Dashboard')).not.toBeInTheDocument();
    expect(consoleError).toHaveBeenCalledWith(expect.any(String), expect.any(InvalidAccessTokenError));
  });

  it('con sesión activa, entrar a /login redirige al dashboard', () => {
    render(
      <AuthContextTestProvider
        session={{ accessToken: 'a', refreshToken: 'r', claims: { sub: 'u1', role: 'MODERATOR', sid: 's1' } }}
      >
        <MemoryRouter initialEntries={['/login']}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/" element={<p>Dashboard</p>} />
          </Routes>
        </MemoryRouter>
      </AuthContextTestProvider>,
    );

    expect(screen.getByText('Dashboard')).toBeInTheDocument();
  });

  it('si la sesión expiró, avisa por qué volvió al login', () => {
    render(
      <AuthContextTestProvider session={null} endReason="expired">
        <MemoryRouter initialEntries={['/login']}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
          </Routes>
        </MemoryRouter>
      </AuthContextTestProvider>,
    );

    expect(screen.getByRole('status')).toHaveTextContent('Tu sesión venció. Volvé a ingresar.');
  });

  it('si llega con estado de navegación o query param de sesión vencida también muestra el aviso', () => {
    const { unmount } = render(
      <AuthContextTestProvider session={null}>
        <MemoryRouter initialEntries={[{ pathname: '/login', state: { endReason: 'expired' } }]}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
          </Routes>
        </MemoryRouter>
      </AuthContextTestProvider>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Tu sesión venció. Volvé a ingresar.');
    unmount();

    const suspendedRender = render(
      <AuthContextTestProvider session={null}>
        <MemoryRouter initialEntries={[{ pathname: '/login', state: { endReason: 'suspended' } }]}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
          </Routes>
        </MemoryRouter>
      </AuthContextTestProvider>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Tu cuenta fue suspendida y se cerró la sesión.');
    suspendedRender.unmount();

    const queryExpired = render(
      <AuthContextTestProvider session={null}>
        <MemoryRouter initialEntries={['/login?motivo=vencida']}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
          </Routes>
        </MemoryRouter>
      </AuthContextTestProvider>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Tu sesión venció. Volvé a ingresar.');
    queryExpired.unmount();

    render(
      <AuthContextTestProvider session={null}>
        <MemoryRouter initialEntries={['/login?expired=1']}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
          </Routes>
        </MemoryRouter>
      </AuthContextTestProvider>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Tu sesión venció. Volvé a ingresar.');
  });

  describe('primer ingreso con contraseña temporal (#50)', () => {
    function mustChange() {
      vi.spyOn(authClient, 'adminLogin').mockRejectedValue(
        new authClient.AdminLoginError(
          403,
          'Tenés que cambiar la contraseña temporal antes de ingresar.',
          undefined,
          'PASSWORD_CHANGE_REQUIRED',
        ),
      );
    }

    it('pide la nueva contraseña y al guardarla entra al dashboard', async () => {
      mustChange();
      const changeSpy = vi.spyOn(authClient, 'changeTemporaryPassword').mockResolvedValue({
        accessToken: fakeJwt({ sub: 'u1', role: 'MODERATOR', sid: 's1' }),
        refreshToken: 'refresh-tok',
        tokenType: 'Bearer',
        expiresIn: 900,
      });
      const user = userEvent.setup();
      renderLoginPage();

      await submitForm(user, 'nuevo@udesa.edu.ar', 'Temporal1234abcd');
      expect(await screen.findByRole('heading', { name: /cambiá tu contraseña temporal/i })).toBeInTheDocument();
      await user.type(screen.getByLabelText(/^nueva contraseña/i), 'NuevaClave123');
      await user.type(screen.getByLabelText(/repetí la nueva contraseña/i), 'NuevaClave123');
      await user.click(screen.getByRole('button', { name: /guardar y entrar/i }));

      await waitFor(() => expect(screen.getByText('Dashboard')).toBeInTheDocument());
      expect(changeSpy).toHaveBeenCalledWith(
        'nuevo@udesa.edu.ar',
        'Temporal1234abcd',
        'NuevaClave123',
        'NuevaClave123',
      );
    });

    it('si las contraseñas no coinciden avisa sin llamar al backend', async () => {
      mustChange();
      const changeSpy = vi.spyOn(authClient, 'changeTemporaryPassword');
      const user = userEvent.setup();
      renderLoginPage();

      await submitForm(user, 'nuevo@udesa.edu.ar', 'Temporal1234abcd');
      await user.type(await screen.findByLabelText(/^nueva contraseña/i), 'NuevaClave123');
      await user.type(screen.getByLabelText(/repetí la nueva contraseña/i), 'OtraClave123');
      await user.click(screen.getByRole('button', { name: /guardar y entrar/i }));

      expect(await screen.findByRole('alert')).toHaveTextContent(/no coinciden/i);
      expect(changeSpy).not.toHaveBeenCalled();
    });

    it('muestra el error del backend (por ejemplo, temporal vencida)', async () => {
      mustChange();
      vi.spyOn(authClient, 'changeTemporaryPassword').mockRejectedValue(
        new authClient.AdminLoginError(
          403,
          'La contraseña temporal venció. Pedile una nueva a un SuperAdmin.',
          undefined,
          'TEMPORARY_PASSWORD_EXPIRED',
        ),
      );
      const user = userEvent.setup();
      renderLoginPage();

      await submitForm(user, 'nuevo@udesa.edu.ar', 'Temporal1234abcd');
      await user.type(await screen.findByLabelText(/^nueva contraseña/i), 'NuevaClave123');
      await user.type(screen.getByLabelText(/repetí la nueva contraseña/i), 'NuevaClave123');
      await user.click(screen.getByRole('button', { name: /guardar y entrar/i }));

      expect(await screen.findByRole('alert')).toHaveTextContent(/venció/i);
      expect(screen.queryByText('Dashboard')).not.toBeInTheDocument();
    });

    it('la temporal vencida en el login muestra el mensaje sin pedir cambio', async () => {
      vi.spyOn(authClient, 'adminLogin').mockRejectedValue(
        new authClient.AdminLoginError(
          403,
          'La contraseña temporal venció. Pedile una nueva a un SuperAdmin.',
          undefined,
          'TEMPORARY_PASSWORD_EXPIRED',
        ),
      );
      const user = userEvent.setup();
      renderLoginPage();

      await submitForm(user, 'nuevo@udesa.edu.ar', 'Temporal1234abcd');

      expect(await screen.findByRole('alert')).toHaveTextContent(/pedile una nueva/i);
      expect(screen.queryByRole('heading', { name: /cambiá tu contraseña/i })).not.toBeInTheDocument();
    });

    it('"Volver" regresa al formulario de ingreso', async () => {
      mustChange();
      const user = userEvent.setup();
      renderLoginPage();

      await submitForm(user, 'nuevo@udesa.edu.ar', 'Temporal1234abcd');
      await user.click(await screen.findByRole('button', { name: /volver/i }));

      expect(screen.getByRole('heading', { name: /ingreso de administradores/i })).toBeInTheDocument();
    });
  });
});
