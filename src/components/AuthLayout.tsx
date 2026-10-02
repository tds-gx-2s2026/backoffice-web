import type { ReactNode } from 'react';

/** Marco de las pantallas sin sesión: login, cambio de contraseña temporal y 404. */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="auth">
      <aside className="auth-board" aria-hidden="true">
        <p className="brand">
          udesa-x <span className="brand-tag">Backoffice</span>
        </p>
        <p className="auth-board-note">Moderación y administración de cuentas</p>
      </aside>
      <main className="auth-panel">
        <div className="auth-card">{children}</div>
      </main>
    </div>
  );
}
