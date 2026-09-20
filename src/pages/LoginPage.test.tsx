import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as authClient from '../api/authClient';
import { AuthProvider } from '../auth/AuthContext';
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
});
