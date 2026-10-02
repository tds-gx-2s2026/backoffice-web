import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AuthContextTestProvider } from '../auth/AuthContextTestProvider';
import type { Session } from '../auth/useAuth';
import { DashboardPage } from './DashboardPage';

function renderDashboard(session: Session) {
  return render(
    <AuthContextTestProvider session={session}>
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    </AuthContextTestProvider>,
  );
}

describe('DashboardPage', () => {
  it('muestra el rol de la sesión activa', () => {
    renderDashboard({
      accessToken: 'a',
      refreshToken: 'r',
      claims: { sub: 'u1', role: 'MODERATOR', sid: 's1' },
    });

    expect(screen.getByText(/moderator/i)).toBeInTheDocument();
  });

  it('MODERATOR no ve la gestión de administradores', () => {
    renderDashboard({
      accessToken: 'a',
      refreshToken: 'r',
      claims: { sub: 'u1', role: 'MODERATOR', sid: 's1' },
    });

    expect(screen.queryByText(/gestión de administradores/i)).not.toBeInTheDocument();
  });

  it('SUPERADMIN sí ve la gestión de administradores', () => {
    renderDashboard({
      accessToken: 'a',
      refreshToken: 'r',
      claims: { sub: 'u1', role: 'SUPERADMIN', sid: 's1' },
    });

    expect(screen.getByRole('link', { name: /gestión de administradores/i })).toHaveAttribute(
      'href',
      '/administradores',
    );
  });

  it.each(['MODERATOR', 'SUPERADMIN'] as const)('%s ve el acceso a Bloqueo de usuarios', (role) => {
    renderDashboard({
      accessToken: 'a',
      refreshToken: 'r',
      claims: { sub: 'u1', role, sid: 's1' },
    });

    expect(screen.getByRole('link', { name: /bloqueo de usuarios/i })).toHaveAttribute(
      'href',
      '/usuarios',
    );
  });

  it('el botón de cerrar sesión invoca logout del contexto', async () => {
    const onLogout = vi.fn();
    const user = userEvent.setup();
    render(
      <AuthContextTestProvider
        session={{ accessToken: 'a', refreshToken: 'r', claims: { sub: 'u1', role: 'SUPERADMIN', sid: 's1' } }}
        onLogout={onLogout}
      >
        <MemoryRouter>
          <DashboardPage />
        </MemoryRouter>
      </AuthContextTestProvider>,
    );

    await user.click(screen.getByRole('button', { name: /cerrar sesión/i }));

    expect(onLogout).toHaveBeenCalledOnce();
  });

  it('SUPERADMIN ve la exportación de usuarios (#170)', () => {
    renderDashboard({
      accessToken: 'a',
      refreshToken: 'r',
      claims: { sub: 'u1', role: 'SUPERADMIN', sid: 's1' },
    });

    expect(screen.getByRole('heading', { name: /exportar usuarios/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /descargar csv/i })).toBeInTheDocument();
  });

  it('MODERATOR no ve la exportación de usuarios (CA.2)', () => {
    renderDashboard({
      accessToken: 'a',
      refreshToken: 'r',
      claims: { sub: 'u1', role: 'MODERATOR', sid: 's1' },
    });

    expect(screen.queryByRole('heading', { name: /exportar usuarios/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /descargar csv/i })).not.toBeInTheDocument();
  });
});
