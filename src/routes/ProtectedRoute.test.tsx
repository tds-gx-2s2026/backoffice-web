import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AuthContextTestProvider } from '../auth/AuthContextTestProvider';
import type { Session } from '../auth/useAuth';
import { ProtectedRoute } from './ProtectedRoute';

function renderWithSession(session: Session | null) {
  return render(
    <AuthContextTestProvider session={session}>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/login" element={<p>Login</p>} />
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <p>Contenido protegido</p>
              </ProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    </AuthContextTestProvider>,
  );
}

describe('ProtectedRoute', () => {
  it('sin sesión redirige a /login', () => {
    renderWithSession(null);

    expect(screen.getByText('Login')).toBeInTheDocument();
    expect(screen.queryByText('Contenido protegido')).not.toBeInTheDocument();
  });

  it('con sesión activa renderiza el contenido', () => {
    renderWithSession({
      accessToken: 'a',
      refreshToken: 'r',
      claims: { sub: 'u1', role: 'MODERATOR', sid: 's1' },
    });

    expect(screen.getByText('Contenido protegido')).toBeInTheDocument();
  });

  it('con un rol fuera de la lista muestra pantalla 403 con link al inicio y cerrar sesión', async () => {
    const onLogout = vi.fn();
    const user = userEvent.setup();
    render(
      <AuthContextTestProvider
        session={{ accessToken: 'a', refreshToken: 'r', claims: { sub: 'u1', role: 'MODERATOR', sid: 's1' } }}
        onLogout={onLogout}
      >
        <MemoryRouter initialEntries={['/administradores']}>
          <Routes>
            <Route path="/" element={<p>Inicio</p>} />
            <Route
              path="/administradores"
              element={
                <ProtectedRoute roles={['SUPERADMIN']}>
                  <p>Solo superadmin</p>
                </ProtectedRoute>
              }
            />
          </Routes>
        </MemoryRouter>
      </AuthContextTestProvider>,
    );

    expect(screen.getByRole('heading', { name: 'No tenés permisos para ver esta sección' })).toBeInTheDocument();
    expect(screen.queryByText('Solo superadmin')).not.toBeInTheDocument();

    const main = screen.getByRole('main');
    expect(within(main).getByRole('link', { name: 'Volver al inicio' })).toHaveAttribute('href', '/');

    await user.click(within(main).getByRole('button', { name: 'Cerrar sesión' }));
    expect(onLogout).toHaveBeenCalledOnce();
  });
});
