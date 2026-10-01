import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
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

  it('con un rol fuera de la lista vuelve al inicio', () => {
    render(
      <AuthContextTestProvider
        session={{ accessToken: 'a', refreshToken: 'r', claims: { sub: 'u1', role: 'MODERATOR', sid: 's1' } }}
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

    expect(screen.getByText('Inicio')).toBeInTheDocument();
    expect(screen.queryByText('Solo superadmin')).not.toBeInTheDocument();
  });
});
