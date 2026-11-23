import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminApiError } from '../api/adminUsersClient';
import { GatewayConfigError } from '../api/authClient';
import * as feedbackClient from '../api/feedbackClient';
import type { FeedbackItem, FeedbackPage as FeedbackPageData } from '../api/feedbackClient';
import { AuthContextTestProvider } from '../auth/AuthContextTestProvider';
import type { Session } from '../auth/useAuth';
import { FeedbackPage } from './FeedbackPage';

const ANA_ID = '7f1c2a4e-0000-4000-8000-000000000001';
const BETO_ID = '7f1c2a4e-0000-4000-8000-000000000002';

const session: Session = {
  accessToken: 'access-jwt',
  refreshToken: 'r',
  claims: { sub: 'admin-id', role: 'MODERATOR', sid: 's1' },
};

function makeItem(overrides: Partial<FeedbackItem> = {}): FeedbackItem {
  return {
    id: 'f1',
    userId: ANA_ID,
    username: '@ana',
    userStatus: 'ACTIVE',
    content: 'La app se cierra al abrir el perfil',
    platform: 'android',
    appVersion: '1.4.0',
    status: 'NEW',
    createdAt: '2026-11-18T15:30:00Z',
    readAt: null,
    resolvedAt: null,
    resolvedBy: null,
    ...overrides,
  };
}

const bug = makeItem();
const idea = makeItem({
  id: 'f2',
  userId: BETO_ID,
  username: '@beto',
  content: 'Estaría bueno un modo oscuro',
  platform: 'ios',
  appVersion: '2.0.1',
  status: 'READ',
  readAt: '2026-11-18T16:00:00Z',
});

function pageOf(items: FeedbackItem[], page = 0, totalPages = 1): FeedbackPageData {
  return { items, page, size: 20, totalElements: items.length, totalPages };
}

function renderPage(current: Session | null = session) {
  return render(
    <AuthContextTestProvider session={current}>
      <MemoryRouter>
        <FeedbackPage />
      </MemoryRouter>
    </AuthContextTestProvider>,
  );
}

function findReport(name: RegExp | string) {
  return screen.findByRole('article', { name: typeof name === 'string' ? `Reporte de ${name}` : name });
}

describe('FeedbackPage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('CA.1: muestra texto, usuario, dispositivo y fecha de cada reporte de la bandeja', async () => {
    const list = vi.spyOn(feedbackClient, 'listFeedback').mockResolvedValue(pageOf([bug, idea]));
    renderPage();

    const ana = await findReport('@ana');
    expect(list).toHaveBeenCalledWith(expect.any(Function), 'OPEN', 0);
    expect(within(ana).getByText('La app se cierra al abrir el perfil')).toBeInTheDocument();
    expect(within(ana).getByText('@ana')).toBeInTheDocument();
    expect(within(ana).getByText(ANA_ID)).toBeInTheDocument();
    expect(within(ana).getByText('Android · App 1.4.0')).toBeInTheDocument();
    expect(within(ana).getByText('Nuevo')).toBeInTheDocument();
    expect(within(ana).getByRole('time')).toHaveAttribute('dateTime', bug.createdAt);

    const beto = await findReport('@beto');
    expect(within(beto).getByText('iOS · App 2.0.1')).toBeInTheDocument();
    expect(within(beto).getByText('Leído')).toBeInTheDocument();
    // Un leído ya no ofrece "Marcar como leído", pero sí resolver.
    expect(within(beto).queryByRole('button', { name: 'Marcar como leído' })).not.toBeInTheDocument();
    expect(within(beto).getByRole('button', { name: 'Marcar como resuelto' })).toBeInTheDocument();
  });

  it('CA.3: el reporte de una cuenta eliminada muestra el ID y el estado', async () => {
    vi.spyOn(feedbackClient, 'listFeedback').mockResolvedValue(
      pageOf([makeItem({ username: null, userStatus: 'DELETED' })]),
    );
    renderPage();

    const report = await findReport(ANA_ID);
    expect(within(report).getByText(ANA_ID)).toBeInTheDocument();
    expect(within(report).getByText('Eliminada')).toBeInTheDocument();
  });

  it('muestra el estado de una cuenta bloqueada y avisa si la cuenta ya no existe', async () => {
    vi.spyOn(feedbackClient, 'listFeedback').mockResolvedValue(
      pageOf([
        makeItem({ userStatus: 'SUSPENDED' }),
        makeItem({ id: 'f3', userId: BETO_ID, username: null, userStatus: null }),
      ]),
    );
    renderPage();

    expect(within(await findReport('@ana')).getByText('Bloqueada')).toBeInTheDocument();
    expect(within(await findReport(BETO_ID)).getByText(/Cuenta no disponible/)).toBeInTheDocument();
  });

  it('CA.2: marcar como leído deja el reporte en la bandeja con el nuevo estado', async () => {
    vi.spyOn(feedbackClient, 'listFeedback').mockResolvedValue(pageOf([bug]));
    const markRead = vi
      .spyOn(feedbackClient, 'markFeedbackRead')
      .mockResolvedValue({ ...bug, status: 'READ', readAt: '2026-11-19T10:00:00Z' });
    renderPage();

    const report = await findReport('@ana');
    await userEvent.click(within(report).getByRole('button', { name: 'Marcar como leído' }));

    expect(markRead).toHaveBeenCalledWith(expect.any(Function), 'f1');
    expect(await screen.findByRole('status')).toHaveTextContent('Reporte marcado como leído.');
    expect(within(report).getByText('Leído')).toBeInTheDocument();
    expect(within(report).queryByRole('button', { name: 'Marcar como leído' })).not.toBeInTheDocument();
  });

  it('CA.2: resolver saca el reporte de la bandeja principal y recarga', async () => {
    const list = vi
      .spyOn(feedbackClient, 'listFeedback')
      .mockResolvedValueOnce(pageOf([bug, idea]))
      .mockResolvedValueOnce(pageOf([idea]));
    vi.spyOn(feedbackClient, 'resolveFeedback').mockResolvedValue({ ...bug, status: 'RESOLVED' });
    renderPage();

    const report = await findReport('@ana');
    await userEvent.click(within(report).getByRole('button', { name: 'Marcar como resuelto' }));

    expect(await screen.findByRole('status')).toHaveTextContent('salió de la bandeja principal');
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('article', { name: 'Reporte de @ana' })).not.toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Reporte de @beto' })).toBeInTheDocument();
  });

  it('el filtro Resueltos lista los resueltos sin acciones', async () => {
    const resolved = makeItem({ status: 'RESOLVED', readAt: '2026-11-19T10:00:00Z', resolvedAt: '2026-11-19T10:00:00Z' });
    const list = vi
      .spyOn(feedbackClient, 'listFeedback')
      .mockResolvedValueOnce(pageOf([]))
      .mockResolvedValueOnce(pageOf([resolved]));
    renderPage();

    expect(await screen.findByText('No hay reportes pendientes en la bandeja.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Resueltos' }));

    const report = await findReport('@ana');
    expect(list).toHaveBeenLastCalledWith(expect.any(Function), 'RESOLVED', 0);
    expect(screen.getByRole('button', { name: 'Resueltos' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(report).getByText('Resuelto')).toBeInTheDocument();
    expect(within(report).queryByRole('button')).not.toBeInTheDocument();

    // Volver a tocar el filtro activo no recarga.
    await userEvent.click(screen.getByRole('button', { name: 'Resueltos' }));
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('en Todos, resolver actualiza el reporte en el lugar', async () => {
    vi.spyOn(feedbackClient, 'listFeedback')
      .mockResolvedValueOnce(pageOf([bug]))
      .mockResolvedValueOnce(pageOf([bug]));
    vi.spyOn(feedbackClient, 'resolveFeedback').mockResolvedValue({ ...bug, status: 'RESOLVED' });
    renderPage();

    await findReport('@ana');
    await userEvent.click(screen.getByRole('button', { name: 'Todos' }));
    const report = await findReport('@ana');
    await waitFor(() => expect(within(report).getByRole('button', { name: 'Marcar como resuelto' })).toBeEnabled());
    await userEvent.click(within(report).getByRole('button', { name: 'Marcar como resuelto' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Reporte marcado como resuelto.');
    expect(within(report).getByText('Resuelto')).toBeInTheDocument();
  });

  it('si otro administrador ya lo resolvió avisa y recarga', async () => {
    const list = vi
      .spyOn(feedbackClient, 'listFeedback')
      .mockResolvedValueOnce(pageOf([bug]))
      .mockResolvedValueOnce(pageOf([]));
    vi.spyOn(feedbackClient, 'resolveFeedback').mockRejectedValue(
      new AdminApiError(409, 'El reporte ya está resuelto'),
    );
    renderPage();

    await userEvent.click(within(await findReport('@ana')).getByRole('button', { name: 'Marcar como resuelto' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Otro administrador ya resolvió este reporte.');
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('No hay reportes pendientes en la bandeja.')).toBeInTheDocument();
  });

  it('un error de red al marcar se muestra y no recarga', async () => {
    const list = vi.spyOn(feedbackClient, 'listFeedback').mockResolvedValue(pageOf([bug]));
    vi.spyOn(feedbackClient, 'markFeedbackRead').mockRejectedValue(new TypeError('Failed to fetch'));
    renderPage();

    await userEvent.click(within(await findReport('@ana')).getByRole('button', { name: 'Marcar como leído' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo conectar con el servidor');
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('un error al cargar ofrece Reintentar', async () => {
    const list = vi
      .spyOn(feedbackClient, 'listFeedback')
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(pageOf([bug]));
    renderPage();

    await userEvent.click(await screen.findByRole('button', { name: 'Reintentar' }));

    expect(await findReport('@ana')).toBeInTheDocument();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['403', new AdminApiError(403, 'Solo un administrador activo puede ver el feedback')],
    ['config', new GatewayConfigError('mal')],
  ])('con %s no ofrece Reintentar', async (_label, caught) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(feedbackClient, 'listFeedback').mockRejectedValue(caught);
    renderPage();

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).not.toBeInTheDocument();
  });

  it('pagina y, si la página queda vacía, vuelve a la anterior', async () => {
    const list = vi
      .spyOn(feedbackClient, 'listFeedback')
      .mockResolvedValueOnce(pageOf([bug], 0, 2))
      .mockResolvedValueOnce(pageOf([], 1, 1))
      .mockResolvedValueOnce(pageOf([idea], 0, 1));
    renderPage();

    await findReport('@ana');
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Siguiente' }));

    expect(await findReport('@beto')).toBeInTheDocument();
    expect(list.mock.calls.map((call) => call[2])).toEqual([0, 1, 0]);
    expect(screen.getByText('Página 1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeDisabled();
  });

  it.each(['list-first', 'mutation-first'] as const)(
    'no mezcla un resuelto de Todos en Bandeja cuando cambia el filtro (%s)', async (order) => {
      let finishMutation!: (item: FeedbackItem) => void;
      let finishOpen!: (page: FeedbackPageData) => void;
      const mutation = new Promise<FeedbackItem>((resolve) => { finishMutation = resolve; });
      const open = new Promise<FeedbackPageData>((resolve) => { finishOpen = resolve; });
      const list = vi.spyOn(feedbackClient, 'listFeedback')
        .mockResolvedValueOnce(pageOf([bug]))
        .mockResolvedValueOnce(pageOf([bug]))
        .mockReturnValueOnce(open)
        .mockResolvedValue(pageOf([]));
      vi.spyOn(feedbackClient, 'resolveFeedback').mockReturnValue(mutation);
      renderPage();
      await findReport('@ana');
      await userEvent.click(screen.getByRole('button', { name: 'Todos' }));
      const report = await findReport('@ana');
      await userEvent.click(within(report).getByRole('button', { name: 'Marcar como resuelto' }));
      await userEvent.click(screen.getByRole('button', { name: 'Bandeja' }));
      await waitFor(() => expect(list).toHaveBeenCalledTimes(3));

      if (order === 'list-first') {
        await act(async () => { finishOpen(pageOf([bug])); });
        expect(await findReport('@ana')).toBeInTheDocument();
      }
      await act(async () => { finishMutation({ ...bug, status: 'RESOLVED' }); });
      await waitFor(() => expect(list).toHaveBeenCalledTimes(4));
      expect(list).toHaveBeenLastCalledWith(expect.any(Function), 'OPEN', 0);
      if (order === 'mutation-first') {
        // La lista iniciada antes de la mutación ya no puede reinstalar datos viejos.
        await act(async () => { finishOpen(pageOf([bug])); });
      }
      expect(await screen.findByText('No hay reportes pendientes en la bandeja.')).toBeInTheDocument();
      expect(screen.queryByRole('article', { name: 'Reporte de @ana' })).not.toBeInTheDocument();
    },
  );

  it('al terminar una mutación recarga la página vigente, no la página capturada', async () => {
    let finish!: (item: FeedbackItem) => void;
    const mutation = new Promise<FeedbackItem>((resolve) => { finish = resolve; });
    const list = vi.spyOn(feedbackClient, 'listFeedback')
      .mockResolvedValueOnce(pageOf([bug], 0, 2))
      .mockResolvedValueOnce(pageOf([bug], 0, 2))
      .mockResolvedValueOnce(pageOf([idea], 1, 2))
      .mockResolvedValue(pageOf([idea], 1, 2));
    vi.spyOn(feedbackClient, 'resolveFeedback').mockReturnValue(mutation);
    renderPage();
    await findReport('@ana');
    await userEvent.click(screen.getByRole('button', { name: 'Todos' }));
    await userEvent.click(within(await findReport('@ana')).getByRole('button', { name: 'Marcar como resuelto' }));
    await userEvent.click(screen.getByRole('button', { name: 'Siguiente' }));
    await findReport('@beto');
    await act(async () => { finish({ ...bug, status: 'RESOLVED' }); });
    await waitFor(() => expect(list).toHaveBeenCalledTimes(4));
    expect(list.mock.calls.map((call) => call[2])).toEqual([0, 0, 1, 1]);
    expect(screen.getByText('Página 2')).toBeInTheDocument();
    expect(screen.queryByRole('article', { name: 'Reporte de @ana' })).not.toBeInTheDocument();
  });

  it('no renderiza nada sin sesión', () => {
    vi.spyOn(feedbackClient, 'listFeedback').mockResolvedValue(pageOf([]));
    const { container } = renderPage(null);
    expect(container).toBeEmptyDOMElement();
  });
});
