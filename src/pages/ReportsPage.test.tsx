import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as adminUsersClient from '../api/adminUsersClient';
import { AdminApiError, type AdminUser } from '../api/adminUsersClient';
import * as reportsClient from '../api/reportsClient';
import type { ReportCase, ReportCasePage } from '../api/reportsClient';
import { AuthContextTestProvider } from '../auth/AuthContextTestProvider';
import type { AdminRole } from '../auth/jwt';
import type { Session } from '../auth/useAuth';
import { ReportsPage } from './ReportsPage';

const ANA_ID = 'ana-id';
const BETO_ID = 'beto-id';

function makeSession(role: AdminRole = 'MODERATOR', sub = 'admin-id'): Session {
  return { accessToken: 'access-jwt', refreshToken: 'r', claims: { sub, role, sid: 's1' } };
}

function makeUser(id: string, username: string, overrides: Partial<AdminUser> = {}): AdminUser {
  return {
    id,
    username,
    email: `${username.slice(1)}@udesa.edu.ar`,
    displayName: username.slice(1).toUpperCase(),
    role: 'USER',
    status: 'ACTIVE',
    suspensionReason: null,
    suspendedAt: null,
    suspendedBy: null,
    ...overrides,
  };
}

const anaCase: ReportCase = {
  reportedId: ANA_ID,
  reporterCount: 3,
  reportCount: 3,
  reasons: { HARASSMENT: 1, SPAM: 2 },
  lastReportedAt: '2026-10-17T15:30:00Z',
  reports: [
    { id: 'r1', reporterId: 'rep-1', reason: 'SPAM', createdAt: '2026-10-17T15:30:00Z' },
    { id: 'r2', reporterId: 'rep-2', reason: 'SPAM', createdAt: '2026-10-16T10:00:00Z' },
    { id: 'r3', reporterId: 'rep-3', reason: 'HARASSMENT', createdAt: '2026-10-15T10:00:00Z' },
  ],
};

const betoCase: ReportCase = {
  reportedId: BETO_ID,
  reporterCount: 1,
  reportCount: 1,
  reasons: { IMPERSONATION: 1 },
  lastReportedAt: '2026-10-16T09:00:00Z',
  reports: [{ id: 'r9', reporterId: 'rep-1', reason: 'IMPERSONATION', createdAt: '2026-10-16T09:00:00Z' }],
};

function pageOf(items: ReportCase[], page = 0, hasNext = false): ReportCasePage {
  return { items, page, hasNext };
}

const users: Record<string, AdminUser> = {
  [ANA_ID]: makeUser(ANA_ID, '@ana'),
  [BETO_ID]: makeUser(BETO_ID, '@beto'),
  'rep-1': makeUser('rep-1', '@carla'),
  'rep-2': makeUser('rep-2', '@dani'),
  'rep-3': makeUser('rep-3', '@eli'),
};

function mockLookup(overrides: Record<string, AdminUser | Error> = {}) {
  return vi.spyOn(adminUsersClient, 'lookupUser').mockImplementation(async (_fetch, query) => {
    const found = overrides[query] ?? users[query];
    if (found instanceof Error) throw found;
    if (!found) throw new AdminApiError(404, 'Usuario no encontrado');
    return found;
  });
}

function renderPage(session: Session = makeSession()) {
  return render(
    <AuthContextTestProvider session={session}>
      <MemoryRouter>
        <ReportsPage />
      </MemoryRouter>
    </AuthContextTestProvider>,
  );
}

async function findCase(handleOrId: string) {
  return screen.findByRole('region', { name: new RegExp(`caso de ${handleOrId}`, 'i') });
}

describe('ReportsPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('muestra los casos en el orden recibido con handle, denunciantes y motivos', async () => {
    const list = vi.spyOn(reportsClient, 'listReportCases').mockResolvedValue(pageOf([anaCase, betoCase]));
    mockLookup();
    renderPage();

    const ana = await findCase('@ana');
    const regions = screen.getAllByRole('region', { name: /caso de/i });
    expect(regions).toHaveLength(2);
    expect(regions[0]).toBe(ana);
    expect(regions[1]).toBe(await findCase('@beto'));
    expect(list).toHaveBeenCalledWith(expect.any(Function), 0);

    expect(within(ana).getByText('ANA')).toBeInTheDocument();
    expect(within(ana).getByText('3 denunciantes')).toBeInTheDocument();
    expect(within(ana).getByText(/Spam \(2\)/)).toBeInTheDocument();
    expect(within(ana).getByText(/Acoso \(1\)/)).toBeInTheDocument();
    expect(within(ana).getByText('Activa')).toBeInTheDocument();
    expect(within(regions[1]).getByText('1 denunciante')).toBeInTheDocument();
    expect(within(regions[1]).getByText(/Suplantación de identidad \(1\)/)).toBeInTheDocument();
  });

  it('muestra En revisión para cuentas UNDER_REVIEW', async () => {
    vi.spyOn(reportsClient, 'listReportCases').mockResolvedValue(pageOf([anaCase]));
    mockLookup({ [ANA_ID]: makeUser(ANA_ID, '@ana', { status: 'UNDER_REVIEW' }) });
    renderPage();

    expect(within(await findCase('@ana')).getByText('En revisión')).toBeInTheDocument();
  });

  it('si el lookup de un caso falla muestra Cuenta no disponible y el resto igual', async () => {
    vi.spyOn(reportsClient, 'listReportCases').mockResolvedValue(pageOf([anaCase, betoCase]));
    mockLookup({ [ANA_ID]: new AdminApiError(404, 'Usuario no encontrado') });
    renderPage();

    const failed = await findCase(ANA_ID);
    expect(within(failed).getByText('Cuenta no disponible')).toBeInTheDocument();
    expect(within(failed).getByText('3 denunciantes')).toBeInTheDocument();
    // Sin la cuenta no se sabe su rol: no se ofrece suspender, pero sí resolver.
    expect(within(failed).queryByRole('button', { name: /suspender cuenta/i })).not.toBeInTheDocument();
    expect(within(failed).getByRole('button', { name: 'Resolver caso' })).toBeInTheDocument();

    const beto = await findCase('@beto');
    expect(within(beto).getByRole('button', { name: /suspender cuenta/i })).toBeInTheDocument();
  });

  it('descartar una denuncia llama a dismissReport y recarga', async () => {
    const list = vi
      .spyOn(reportsClient, 'listReportCases')
      .mockResolvedValueOnce(pageOf([anaCase]))
      .mockResolvedValueOnce(pageOf([{ ...anaCase, reporterCount: 2, reportCount: 2, reports: anaCase.reports.slice(1) }]));
    const dismiss = vi.spyOn(reportsClient, 'dismissReport').mockResolvedValue();
    mockLookup();
    const user = userEvent.setup();
    renderPage();

    const ana = await findCase('@ana');
    await user.click(within(ana).getByRole('button', { name: 'Ver denuncias' }));
    // Los denunciantes se hidratan recién al expandir.
    const first = await within(ana).findByRole('listitem', { name: /denuncia de @carla/i });
    expect(within(ana).getByText('@dani')).toBeInTheDocument();
    await user.click(within(first).getByRole('button', { name: 'Descartar denuncia' }));

    expect(dismiss).toHaveBeenCalledWith(expect.any(Function), 'r1');
    expect(await screen.findByRole('status')).toHaveTextContent(/denuncia descartada/i);
    await waitFor(() => expect(within(ana).getByText('2 denunciantes')).toBeInTheDocument());
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('resolver pide confirmación, llama a resolveReportCase y el caso desaparece', async () => {
    vi.spyOn(reportsClient, 'listReportCases')
      .mockResolvedValueOnce(pageOf([anaCase, betoCase]))
      .mockResolvedValueOnce(pageOf([betoCase]));
    const resolve = vi.spyOn(reportsClient, 'resolveReportCase').mockResolvedValue();
    mockLookup();
    const user = userEvent.setup();
    renderPage();

    const ana = await findCase('@ana');
    await user.click(within(ana).getByRole('button', { name: 'Resolver caso' }));
    expect(resolve).not.toHaveBeenCalled();
    expect(within(ana).queryByText(/la cuenta se va a reactivar/i)).not.toBeInTheDocument();
    await user.click(within(ana).getByRole('button', { name: /confirmar/i }));

    expect(resolve).toHaveBeenCalledWith(expect.any(Function), ANA_ID);
    expect(await screen.findByRole('status')).toHaveTextContent(/caso de @ana quedó resuelto/i);
    await waitFor(() => expect(screen.queryByRole('region', { name: /caso de @ana/i })).not.toBeInTheDocument());
    expect(screen.getByRole('region', { name: /caso de @beto/i })).toBeInTheDocument();
  });

  it('resolver un caso en revisión avisa que la cuenta se reactiva', async () => {
    vi.spyOn(reportsClient, 'listReportCases').mockResolvedValue(pageOf([anaCase]));
    mockLookup({ [ANA_ID]: makeUser(ANA_ID, '@ana', { status: 'UNDER_REVIEW' }) });
    const user = userEvent.setup();
    renderPage();

    const ana = await findCase('@ana');
    await user.click(within(ana).getByRole('button', { name: 'Resolver caso' }));

    expect(within(ana).getByRole('group', { name: /confirmación/i })).toHaveTextContent(
      /la cuenta se va a reactivar/i,
    );
  });

  it('suspender precarga el motivo, suspende y después resuelve', async () => {
    vi.spyOn(reportsClient, 'listReportCases')
      .mockResolvedValueOnce(pageOf([anaCase]))
      .mockResolvedValueOnce(pageOf([]));
    const suspend = vi
      .spyOn(adminUsersClient, 'suspendUser')
      .mockResolvedValue(makeUser(ANA_ID, '@ana', { status: 'SUSPENDED' }));
    const resolve = vi.spyOn(reportsClient, 'resolveReportCase').mockResolvedValue();
    mockLookup();
    const user = userEvent.setup();
    renderPage();

    const ana = await findCase('@ana');
    await user.click(within(ana).getByRole('button', { name: /suspender cuenta/i }));
    const reason = within(ana).getByLabelText(/motivo de la suspensión/i);
    expect(reason).toHaveValue('Denuncias: Spam (2), Acoso (1)');
    expect(reason).toHaveAttribute('maxLength', '500');
    await user.type(reason, ' reiteradas');
    await user.click(within(ana).getByRole('button', { name: /confirmar suspensión/i }));

    expect(suspend).toHaveBeenCalledWith(expect.any(Function), ANA_ID, 'Denuncias: Spam (2), Acoso (1) reiteradas');
    expect(resolve).toHaveBeenCalledWith(expect.any(Function), ANA_ID);
    expect(suspend.mock.invocationCallOrder[0]).toBeLessThan(resolve.mock.invocationCallOrder[0]);
    expect(await screen.findByRole('status')).toHaveTextContent(/@ana quedó suspendida/i);
    expect(await screen.findByText('No hay denuncias pendientes.')).toBeInTheDocument();
  });

  it('sin motivo no se puede confirmar la suspensión', async () => {
    vi.spyOn(reportsClient, 'listReportCases').mockResolvedValue(pageOf([anaCase]));
    mockLookup();
    const user = userEvent.setup();
    renderPage();

    const ana = await findCase('@ana');
    await user.click(within(ana).getByRole('button', { name: /suspender cuenta/i }));
    await user.clear(within(ana).getByLabelText(/motivo de la suspensión/i));
    await user.type(within(ana).getByLabelText(/motivo de la suspensión/i), '   ');

    expect(within(ana).getByRole('button', { name: /confirmar suspensión/i })).toBeDisabled();
    await user.click(within(ana).getByRole('button', { name: 'Cancelar' }));
    expect(within(ana).queryByLabelText(/motivo de la suspensión/i)).not.toBeInTheDocument();
  });

  it('si suspender falla no resuelve el caso y muestra el error', async () => {
    vi.spyOn(reportsClient, 'listReportCases').mockResolvedValue(pageOf([anaCase]));
    vi.spyOn(adminUsersClient, 'suspendUser').mockRejectedValue(
      new AdminApiError(403, 'No podés actuar sobre esta cuenta'),
    );
    const resolve = vi.spyOn(reportsClient, 'resolveReportCase');
    mockLookup();
    const user = userEvent.setup();
    renderPage();

    const ana = await findCase('@ana');
    await user.click(within(ana).getByRole('button', { name: /suspender cuenta/i }));
    await user.click(within(ana).getByRole('button', { name: /confirmar suspensión/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/no tenés permiso/i);
    expect(alert).toHaveTextContent('No podés actuar sobre esta cuenta');
    expect(resolve).not.toHaveBeenCalled();
    expect(screen.getByRole('region', { name: /caso de @ana/i })).toBeInTheDocument();
  });

  it('si suspender funcionó y resolver falló, reintentar solo resuelve', async () => {
    vi.spyOn(reportsClient, 'listReportCases')
      .mockResolvedValueOnce(pageOf([anaCase]))
      .mockResolvedValueOnce(pageOf([]));
    const suspend = vi
      .spyOn(adminUsersClient, 'suspendUser')
      .mockResolvedValue(makeUser(ANA_ID, '@ana', { status: 'SUSPENDED' }));
    const resolve = vi
      .spyOn(reportsClient, 'resolveReportCase')
      .mockRejectedValueOnce(new AdminApiError(503, 'Servicio no disponible'))
      .mockResolvedValueOnce();
    mockLookup();
    const user = userEvent.setup();
    renderPage();

    const ana = await findCase('@ana');
    await user.click(within(ana).getByRole('button', { name: /suspender cuenta/i }));
    await user.click(within(ana).getByRole('button', { name: /confirmar suspensión/i }));
    await screen.findByRole('alert');
    expect(within(ana).getByText('Bloqueada')).toBeInTheDocument();

    // La confirmación sigue abierta; la cuenta ya está suspendida, así que solo falta resolver.
    await user.click(within(ana).getByRole('button', { name: /confirmar suspensión/i }));

    expect(await screen.findByText('No hay denuncias pendientes.')).toBeInTheDocument();
    expect(suspend).toHaveBeenCalledOnce();
    expect(resolve).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('no ofrece Suspender sobre una cuenta ya suspendida', async () => {
    vi.spyOn(reportsClient, 'listReportCases').mockResolvedValue(pageOf([anaCase]));
    mockLookup({ [ANA_ID]: makeUser(ANA_ID, '@ana', { status: 'SUSPENDED' }) });
    renderPage(makeSession('SUPERADMIN'));

    const ana = await findCase('@ana');
    expect(within(ana).getByText('Bloqueada')).toBeInTheDocument();
    expect(within(ana).getByRole('button', { name: 'Resolver caso' })).toBeInTheDocument();
    expect(within(ana).queryByRole('button', { name: /suspender cuenta/i })).not.toBeInTheDocument();
  });

  it('un moderador no ve Suspender sobre un MODERATOR', async () => {
    vi.spyOn(reportsClient, 'listReportCases').mockResolvedValue(pageOf([anaCase]));
    mockLookup({ [ANA_ID]: makeUser(ANA_ID, '@ana', { role: 'MODERATOR' }) });
    renderPage(makeSession('MODERATOR'));

    const ana = await findCase('@ana');
    expect(within(ana).getByRole('button', { name: 'Resolver caso' })).toBeInTheDocument();
    expect(within(ana).queryByRole('button', { name: /suspender cuenta/i })).not.toBeInTheDocument();
  });

  it('el caso propio no muestra acciones', async () => {
    vi.spyOn(reportsClient, 'listReportCases').mockResolvedValue(pageOf([anaCase]));
    mockLookup();
    const user = userEvent.setup();
    renderPage(makeSession('SUPERADMIN', ANA_ID));

    const own = await findCase('@ana');
    expect(within(own).queryByRole('button', { name: 'Resolver caso' })).not.toBeInTheDocument();
    expect(within(own).queryByRole('button', { name: /suspender cuenta/i })).not.toBeInTheDocument();
    await user.click(within(own).getByRole('button', { name: 'Ver denuncias' }));
    await within(own).findByText('@carla');
    expect(within(own).queryByRole('button', { name: 'Descartar denuncia' })).not.toBeInTheDocument();
  });

  it('deshabilita las acciones mientras una está en curso', async () => {
    vi.spyOn(reportsClient, 'listReportCases').mockResolvedValue(pageOf([anaCase, betoCase]));
    const resolve = vi.spyOn(reportsClient, 'resolveReportCase').mockReturnValue(new Promise(() => {}));
    mockLookup();
    const user = userEvent.setup();
    renderPage();

    const ana = await findCase('@ana');
    const beto = await findCase('@beto');
    await user.click(within(beto).getByRole('button', { name: 'Ver denuncias' }));
    await within(beto).findByText('@carla');
    await user.click(within(ana).getByRole('button', { name: 'Resolver caso' }));
    const confirm = within(ana).getByRole('button', { name: /confirmar/i });
    await user.click(confirm);
    await user.click(confirm);

    expect(confirm).toBeDisabled();
    expect(resolve).toHaveBeenCalledOnce();
    expect(within(beto).getByRole('button', { name: 'Resolver caso' })).toBeDisabled();
    expect(within(beto).getByRole('button', { name: /suspender cuenta/i })).toBeDisabled();
    expect(within(beto).getByRole('button', { name: 'Descartar denuncia' })).toBeDisabled();
  });

  it('al resolver el último caso de la página 1 vuelve a la página 0', async () => {
    const list = vi
      .spyOn(reportsClient, 'listReportCases')
      .mockResolvedValueOnce(pageOf([betoCase], 0, true))
      .mockResolvedValueOnce(pageOf([anaCase], 1, false))
      .mockResolvedValueOnce(pageOf([], 1, false))
      .mockResolvedValueOnce(pageOf([betoCase], 0, false));
    vi.spyOn(reportsClient, 'resolveReportCase').mockResolvedValue();
    mockLookup();
    const user = userEvent.setup();
    renderPage();

    await findCase('@beto');
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    const ana = await findCase('@ana');
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeDisabled();

    await user.click(within(ana).getByRole('button', { name: 'Resolver caso' }));
    await user.click(within(ana).getByRole('button', { name: /confirmar/i }));

    await findCase('@beto');
    expect(list.mock.calls.map(([, page]) => page)).toEqual([0, 1, 1, 0]);
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeDisabled();
    expect(screen.getByText(/página 1/i)).toBeInTheDocument();
  });

  it('sin casos muestra No hay denuncias pendientes', async () => {
    vi.spyOn(reportsClient, 'listReportCases').mockResolvedValue(pageOf([]));
    renderPage();

    expect(await screen.findByText('No hay denuncias pendientes.')).toBeInTheDocument();
  });

  it('403 al listar muestra el mensaje de permiso', async () => {
    vi.spyOn(reportsClient, 'listReportCases').mockRejectedValue(new AdminApiError(403, 'Rol no permitido'));
    renderPage();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/no tenés permiso/i);
    expect(alert).toHaveTextContent('Rol no permitido');
    expect(screen.queryByText('No hay denuncias pendientes.')).not.toBeInTheDocument();
    // Reintentar no cambia la falta de rol.
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
  });

  it('si falla la primera carga, Reintentar vuelve a pedir la misma página', async () => {
    const list = vi
      .spyOn(reportsClient, 'listReportCases')
      .mockRejectedValueOnce(new AdminApiError(503, 'Servicio no disponible'))
      .mockResolvedValueOnce(pageOf([betoCase]));
    mockLookup();
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByRole('alert')).toHaveTextContent('Servicio no disponible');
    await user.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await findCase('@beto')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
    expect(list).toHaveBeenNthCalledWith(2, expect.any(Function), 0);
  });

  it('si la recarga falla después de resolver, el caso resuelto no vuelve a quedar en pantalla', async () => {
    const list = vi
      .spyOn(reportsClient, 'listReportCases')
      .mockResolvedValueOnce(pageOf([anaCase, betoCase]))
      .mockRejectedValueOnce(new AdminApiError(503, 'Servicio no disponible'))
      .mockResolvedValueOnce(pageOf([betoCase]));
    vi.spyOn(reportsClient, 'resolveReportCase').mockResolvedValue();
    mockLookup();
    const user = userEvent.setup();
    renderPage();

    const ana = await findCase('@ana');
    await user.click(within(ana).getByRole('button', { name: 'Resolver caso' }));
    await user.click(within(ana).getByRole('button', { name: /confirmar/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Servicio no disponible');
    expect(screen.getByRole('status')).toHaveTextContent(/caso de @ana quedó resuelto/i);
    expect(screen.queryByRole('region', { name: /caso de @ana/i })).not.toBeInTheDocument();
    expect(within(await findCase('@beto')).getByRole('button', { name: 'Resolver caso' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(list).toHaveBeenCalledTimes(3);
  });

  it('si la recarga falla después de descartar, la denuncia sale del caso y los totales se recalculan', async () => {
    vi.spyOn(reportsClient, 'listReportCases')
      .mockResolvedValueOnce(pageOf([anaCase]))
      .mockRejectedValueOnce(new AdminApiError(503, 'Servicio no disponible'));
    vi.spyOn(reportsClient, 'dismissReport').mockResolvedValue();
    mockLookup();
    const user = userEvent.setup();
    renderPage();

    const ana = await findCase('@ana');
    await user.click(within(ana).getByRole('button', { name: 'Ver denuncias' }));
    const first = await within(ana).findByRole('listitem', { name: /denuncia de @carla/i });
    await user.click(within(first).getByRole('button', { name: 'Descartar denuncia' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Servicio no disponible');
    expect(within(ana).queryByRole('listitem', { name: /denuncia de @carla/i })).not.toBeInTheDocument();
    expect(within(ana).getAllByRole('listitem', { name: /denuncia de/i })).toHaveLength(2);
    expect(within(ana).getByText('2 denunciantes')).toBeInTheDocument();
    expect(within(ana).getByText(/Spam \(1\)/)).toBeInTheDocument();
    expect(within(ana).getByText(/Acoso \(1\)/)).toBeInTheDocument();
  });

  it('descartar la última denuncia de un caso lo saca aunque la recarga falle', async () => {
    vi.spyOn(reportsClient, 'listReportCases')
      .mockResolvedValueOnce(pageOf([anaCase, betoCase]))
      .mockRejectedValueOnce(new AdminApiError(503, 'Servicio no disponible'));
    vi.spyOn(reportsClient, 'dismissReport').mockResolvedValue();
    mockLookup();
    const user = userEvent.setup();
    renderPage();

    const beto = await findCase('@beto');
    await user.click(within(beto).getByRole('button', { name: 'Ver denuncias' }));
    const only = await within(beto).findByRole('listitem', { name: /denuncia de @carla/i });
    await user.click(within(only).getByRole('button', { name: 'Descartar denuncia' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Servicio no disponible');
    expect(screen.queryByRole('region', { name: /caso de @beto/i })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: /caso de @ana/i })).toBeInTheDocument();
  });

  it('un error al listar se limpia cuando la página siguiente carga bien', async () => {
    vi.spyOn(reportsClient, 'listReportCases')
      .mockResolvedValueOnce(pageOf([betoCase], 0, true))
      .mockRejectedValueOnce(new AdminApiError(503, 'Servicio no disponible'))
      .mockResolvedValueOnce(pageOf([betoCase], 0, true));
    mockLookup();
    const user = userEvent.setup();
    renderPage();

    await findCase('@beto');
    await user.click(screen.getByRole('button', { name: 'Siguiente' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Anterior' }));

    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(await findCase('@beto')).toBeInTheDocument();
  });
});
