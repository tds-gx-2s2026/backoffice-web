import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as auditLogsClient from './api/auditLogsClient';
import * as authClient from './api/authClient';
import * as reportsClient from './api/reportsClient';
import { App } from './App';

function fakeJwt(payload: Record<string, unknown>): string {
  const base64Url = (input: string) =>
    btoa(input).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${base64Url(JSON.stringify({ alg: 'HS256' }))}.${base64Url(JSON.stringify(payload))}.sig`;
}

describe('App', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState(null, '', '/');
  });

  it('sin sesión, entrar a "/" redirige al login', () => {
    render(<App initialPath="/" />);

    expect(screen.getByRole('heading', { name: /ingreso de administradores/i })).toBeInTheDocument();
  });

  it('sin sesión, entrar a "/auditoria" redirige al login sin pedir el log', () => {
    const listAuditLogs = vi
      .spyOn(auditLogsClient, 'listAuditLogs')
      .mockResolvedValue({ items: [], page: 0, size: 20, totalElements: 0, totalPages: 0 });

    render(<App initialPath="/auditoria" />);

    expect(screen.getByRole('heading', { name: /ingreso de administradores/i })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Auditoría' })).not.toBeInTheDocument();
    expect(listAuditLogs).not.toHaveBeenCalled();
  });

  it('flujo completo: login -> dashboard -> logout -> vuelve a login', async () => {
    vi.spyOn(authClient, 'adminLogin').mockResolvedValue({
      accessToken: fakeJwt({ sub: 'u1', role: 'SUPERADMIN', sid: 's1' }),
      refreshToken: 'refresh-tok',
      tokenType: 'Bearer',
      expiresIn: 900,
    });
    vi.spyOn(authClient, 'logout').mockResolvedValue(undefined);
    const user = userEvent.setup();

    render(<App initialPath="/login" />);

    await user.type(screen.getByLabelText(/email o usuario/i), 'super@udesa.edu.ar');
    await user.type(screen.getByLabelText(/contraseña/i), 'Password123');
    await user.click(screen.getByRole('button', { name: /ingresar/i }));

    await waitFor(() => expect(screen.getByText('Rol: SUPERADMIN')).toBeInTheDocument());
    expect(screen.getByText(/gestión de administradores/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /cerrar sesión/i }));

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /ingreso de administradores/i })).toBeInTheDocument(),
    );
  });

  it('un SUPERADMIN ve el link "Auditoría" y entra a la pantalla', async () => {
    vi.spyOn(authClient, 'adminLogin').mockResolvedValue({
      accessToken: fakeJwt({ sub: 'u1', role: 'SUPERADMIN', sid: 's1' }),
      refreshToken: 'refresh-tok',
      tokenType: 'Bearer',
      expiresIn: 900,
    });
    const listAuditLogs = vi
      .spyOn(auditLogsClient, 'listAuditLogs')
      .mockResolvedValue({ items: [], page: 0, size: 20, totalElements: 0, totalPages: 0 });
    const user = userEvent.setup();

    render(<App initialPath="/login" />);

    await user.type(screen.getByLabelText(/email o usuario/i), 'super@udesa.edu.ar');
    await user.type(screen.getByLabelText(/contraseña/i), 'Password123');
    await user.click(screen.getByRole('button', { name: /ingresar/i }));
    await user.click(await screen.findByRole('link', { name: 'Auditoría' }));

    expect(screen.getByRole('heading', { name: 'Auditoría' })).toBeInTheDocument();
    expect(await screen.findByText('Todavía no hay acciones registradas.')).toBeInTheDocument();
    expect(listAuditLogs).toHaveBeenCalledWith(expect.any(Function), 0);
  });

  it('un MODERATOR no ve el link "Auditoría" y al entrar muestra 403 con vuelta al inicio', async () => {
    vi.spyOn(authClient, 'adminLogin').mockResolvedValue({
      accessToken: fakeJwt({ sub: 'u1', role: 'MODERATOR', sid: 's1' }),
      refreshToken: 'refresh-tok',
      tokenType: 'Bearer',
      expiresIn: 900,
    });
    const listAuditLogs = vi.spyOn(auditLogsClient, 'listAuditLogs');
    const user = userEvent.setup();
    // BrowserRouter: la sesión vive en memoria, así que para entrar logueado a
    // /auditoria se navega con la URL del navegador en vez de recargar.
    window.history.replaceState(null, '', '/login');

    render(<App />);

    await user.type(screen.getByLabelText(/email o usuario/i), 'mod@udesa.edu.ar');
    await user.type(screen.getByLabelText(/contraseña/i), 'Password123');
    await user.click(screen.getByRole('button', { name: /ingresar/i }));
    await screen.findByText('Rol: MODERATOR');
    expect(screen.queryByRole('link', { name: 'Auditoría' })).not.toBeInTheDocument();

    act(() => {
      window.history.pushState(null, '', '/auditoria');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    expect(await screen.findByRole('heading', { name: 'No tenés permisos para ver esta sección' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Auditoría' })).not.toBeInTheDocument();
    expect(listAuditLogs).not.toHaveBeenCalled();

    await user.click(screen.getByRole('link', { name: 'Volver al inicio' }));
    expect(await screen.findByRole('heading', { name: 'Inicio' })).toBeInTheDocument();
  });

  it('si la sesión vence durante una petición redirige al login avisando que venció', async () => {
    vi.spyOn(authClient, 'adminLogin').mockResolvedValue({
      accessToken: fakeJwt({ sub: 'u1', role: 'SUPERADMIN', sid: 's1' }),
      refreshToken: 'refresh-tok',
      tokenType: 'Bearer',
      expiresIn: 900,
    });
    vi.spyOn(authClient, 'refreshTokens').mockRejectedValue(new authClient.SessionRefreshError(401));
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 401 })));
    const user = userEvent.setup();

    render(<App initialPath="/login" />);

    await user.type(screen.getByLabelText(/email o usuario/i), 'super@udesa.edu.ar');
    await user.type(screen.getByLabelText(/contraseña/i), 'Password123');
    await user.click(screen.getByRole('button', { name: /ingresar/i }));
    await waitFor(() => expect(screen.getByText('Rol: SUPERADMIN')).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Descargar CSV' }));

    expect(await screen.findByRole('heading', { name: /ingreso de administradores/i })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Tu sesión venció. Volvé a ingresar.');

    vi.unstubAllGlobals();
  });

  it('con sesión activa, una ruta inexistente muestra "no encontrada" dentro del shell', async () => {
    vi.spyOn(authClient, 'adminLogin').mockResolvedValue({
      accessToken: fakeJwt({ sub: 'u1', role: 'MODERATOR', sid: 's1' }),
      refreshToken: 'refresh-tok',
      tokenType: 'Bearer',
      expiresIn: 900,
    });
    const user = userEvent.setup();
    window.history.replaceState(null, '', '/login');

    render(<App />);

    await user.type(screen.getByLabelText(/email o usuario/i), 'mod@udesa.edu.ar');
    await user.type(screen.getByLabelText(/contraseña/i), 'Password123');
    await user.click(screen.getByRole('button', { name: /ingresar/i }));
    await screen.findByText('Rol: MODERATOR');

    act(() => {
      window.history.pushState(null, '', '/no-existe');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    expect(await screen.findByRole('heading', { name: 'Página no encontrada' })).toBeInTheDocument();
    expect(screen.getByText('Rol: MODERATOR')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Volver al inicio' })).toHaveAttribute('href', '/');
  });

  it('una ruta inexistente muestra "no encontrada" en vez de una página en blanco', () => {
    render(<App initialPath="/no-existe" />);

    expect(screen.getByRole('heading', { name: /no encontrada/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /volver al inicio/i })).toHaveAttribute('href', '/');
  });

  it('sin sesión, entrar a "/usuarios" redirige al login', () => {
    render(<App initialPath="/usuarios" />);

    expect(screen.getByRole('heading', { name: /ingreso de administradores/i })).toBeInTheDocument();
  });

  it('desde el dashboard se llega a la pantalla de usuarios', async () => {
    vi.spyOn(authClient, 'adminLogin').mockResolvedValue({
      accessToken: fakeJwt({ sub: 'u1', role: 'MODERATOR', sid: 's1' }),
      refreshToken: 'refresh-tok',
      tokenType: 'Bearer',
      expiresIn: 900,
    });
    const user = userEvent.setup();

    render(<App initialPath="/login" />);

    await user.type(screen.getByLabelText(/email o usuario/i), 'mod@udesa.edu.ar');
    await user.type(screen.getByLabelText(/contraseña/i), 'Password123');
    await user.click(screen.getByRole('button', { name: /ingresar/i }));
    await user.click(await screen.findByRole('link', { name: /^usuarios$/i }));

    expect(screen.getByRole('heading', { name: /^usuarios$/i })).toBeInTheDocument();
  });
  it('desde la navegación se llega a la pantalla de denuncias', async () => {
    vi.spyOn(authClient, 'adminLogin').mockResolvedValue({
      accessToken: fakeJwt({ sub: 'u1', role: 'MODERATOR', sid: 's1' }),
      refreshToken: 'refresh-tok',
      tokenType: 'Bearer',
      expiresIn: 900,
    });
    vi.spyOn(reportsClient, 'listReportCases').mockResolvedValue({ items: [], page: 0, hasNext: false });
    const user = userEvent.setup();

    render(<App initialPath="/login" />);

    await user.type(screen.getByLabelText(/email o usuario/i), 'mod@udesa.edu.ar');
    await user.type(screen.getByLabelText(/contraseña/i), 'Password123');
    await user.click(screen.getByRole('button', { name: /ingresar/i }));
    await user.click(await screen.findByRole('link', { name: /denuncias/i }));

    expect(screen.getByRole('heading', { name: /denuncias/i })).toBeInTheDocument();
    expect(await screen.findByText('No hay denuncias pendientes.')).toBeInTheDocument();
  });

  it('sin sesión, entrar a "/denuncias" redirige al login', () => {
    render(<App initialPath="/denuncias" />);

    expect(screen.getByRole('heading', { name: /ingreso de administradores/i })).toBeInTheDocument();
  });
});
