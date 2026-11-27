import { expect, request as apiRequest, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Bloqueo de usuarios por admin (udesa-x#54 / #165) contra el entorno desplegado.
 * Desde #53 la cuenta se encuentra con el buscador de la pantalla Usuarios.
 *
 * Un admin bloquea desde el Backoffice a una cuenta víctima con una sesión
 * abierta, y se verifica que esa sesión muere en el acto (CA.2) y que la cuenta
 * ya no puede volver a entrar. Credenciales por variables de entorno:
 * - E2E_ADMIN_IDENTIFIER / E2E_ADMIN_PASSWORD: un MODERATOR o SUPERADMIN.
 * - E2E_VICTIM_IDENTIFIER / E2E_VICTIM_PASSWORD: una cuenta USER dedicada a este
 *   test, con el email verificado. No usar la de E2E_USER_*: si el test se corta
 *   a la mitad, la cuenta puede quedar bloqueada hasta la próxima corrida.
 *
 * Modifica la cuenta víctima, pero la deja activa antes y después de correr.
 */

const admin = {
  identifier: process.env.E2E_ADMIN_IDENTIFIER,
  password: process.env.E2E_ADMIN_PASSWORD,
};
const victim = {
  identifier: process.env.E2E_VICTIM_IDENTIFIER,
  password: process.env.E2E_VICTIM_PASSWORD,
};

const IDENTITY = '/api/identity';
const ADMIN_LOGIN = `${IDENTITY}/auth/admin/login`;

interface Tokens {
  accessToken: string;
  refreshToken: string;
}

interface AdminUser {
  id: string;
  username: string;
  status: 'ACTIVE' | 'SUSPENDED' | 'DELETED';
}

/** Fila del buscador: solo los campos que usa el test. */
interface AdminUserSummary extends AdminUser {
  email: string;
  lastLoginAt: string | null;
}

test.skip(
  !admin.identifier || !admin.password || !victim.identifier || !victim.password,
  'Faltan E2E_ADMIN_* o E2E_VICTIM_*',
);

async function apiLogin(request: APIRequestContext, path: string, identifier: string, password: string) {
  return request.post(`${IDENTITY}${path}`, { data: { identifier, password } });
}

/**
 * Deja la cuenta víctima activa por API, sin pasar por la UI. Corre antes, por
 * si una corrida anterior se cortó con la cuenta bloqueada, y después, para que
 * el test se pueda repetir.
 */
async function ensureVictimActive(request: APIRequestContext) {
  const login = await apiLogin(request, '/auth/admin/login', admin.identifier!, admin.password!);
  expect(login.status()).toBe(200);
  const { accessToken } = (await login.json()) as Tokens;
  const headers = { Authorization: `Bearer ${accessToken}` };

  const lookup = await request.get(`${IDENTITY}/admin/users/lookup`, {
    headers,
    params: { q: victim.identifier! },
  });
  expect(lookup.status()).toBe(200);
  const user = (await lookup.json()) as AdminUser;

  if (user.status === 'SUSPENDED') {
    const reactivate = await request.post(`${IDENTITY}/admin/users/${user.id}/reactivate`, { headers });
    expect(reactivate.status()).toBe(200);
  }

  await request.post(`${IDENTITY}/auth/logout`, { headers });
}

async function adminLoginInUi(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Email o usuario').fill(admin.identifier!);
  await page.getByLabel('Contraseña').fill(admin.password!);
  const response = page.waitForResponse(
    (candidate) => candidate.url().endsWith(ADMIN_LOGIN) && candidate.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Ingresar' }).click();
  expect((await response).status()).toBe(200);
  await expect(page).toHaveURL(/\/$/);
}

// `request` es por test: en los hooks de archivo se arma un contexto propio.
async function withApi(run: (api: APIRequestContext) => Promise<void>) {
  const api = await apiRequest.newContext({ baseURL: test.info().project.use.baseURL });
  try {
    await run(api);
  } finally {
    await api.dispose();
  }
}

test.beforeAll(async () => {
  await withApi(ensureVictimActive);
});

test.afterAll(async () => {
  await withApi(ensureVictimActive);
});

test('un admin bloquea a un usuario: pierde la sesión en el acto y no puede volver a entrar', async ({
  page,
  request,
}) => {
  // 1. La víctima tiene una sesión abierta en la app y su token sirve.
  const victimLoginStartedAt = Date.now();
  const victimLogin = await apiLogin(request, '/auth/login', victim.identifier!, victim.password!);
  expect(victimLogin.status()).toBe(200);
  const victimTokens = (await victimLogin.json()) as Tokens;
  const victimAuth = { Authorization: `Bearer ${victimTokens.accessToken}` };

  const before = await request.get(`${IDENTITY}/users/me`, { headers: victimAuth });
  expect(before.status()).toBe(200);

  // 2. El admin la busca desde el Backoffice (#53) y la bloquea, con motivo obligatorio (CA.1).
  await adminLoginInUi(page);
  await page.getByRole('navigation', { name: 'Secciones' }).getByRole('link', { name: 'Usuarios', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Usuarios', exact: true })).toBeVisible();

  // La búsqueda es parcial: entre los resultados se elige la fila de la víctima.
  // searchUsers recorta el texto, así que la respuesta se compara contra el recortado.
  const query = victim.identifier!.trim();
  await page.getByLabel('Email, handle o ID').fill(victim.identifier!);
  // Se espera la respuesta de esta búsqueda, no la del listado inicial de la pantalla.
  const searchResponse = page.waitForResponse((candidate) => {
    const url = new URL(candidate.url());
    return url.pathname.endsWith('/admin/users') && url.searchParams.get('q') === query;
  });
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  const found = (await (await searchResponse).json()) as { items: AdminUserSummary[] };

  // Match exacto (id, handle o email), para no agarrar otra cuenta tipo "victim2".
  const normalize = (value: string) => value.replace(/^@/, '').toLowerCase();
  const victimSummary = found.items.find(
    (item) =>
      item.id === query || normalize(item.username) === normalize(query) || normalize(item.email) === normalize(query),
  );
  expect(victimSummary, `la búsqueda de "${query}" no devolvió la cuenta víctima`).toBeDefined();
  const victimRow = page
    .getByRole('row')
    .filter({ has: page.getByRole('cell', { name: victimSummary!.username, exact: true }) });
  await expect(victimRow).toHaveCount(1);

  // #58: el login del paso 1 actualizó la última conexión y la tabla la muestra.
  await expect(page.getByRole('columnheader', { name: 'Última conexión' })).toBeVisible();
  const lastLoginAt = victimSummary!.lastLoginAt;
  expect(lastLoginAt).toBeTruthy();
  // Margen de un minuto por diferencia de reloj con el servidor.
  expect(Date.parse(lastLoginAt!)).toBeGreaterThanOrEqual(victimLoginStartedAt - 60_000);
  // La celda muestra esa fecha (no "Nunca" ni "—").
  const lastLoginCell = victimRow.locator(`time[datetime="${lastLoginAt}"]`);
  await expect(lastLoginCell).toBeVisible();
  await expect(lastLoginCell).toHaveText(/^\d{1,2}\/\d{1,2}\/\d{2,4}/);
  await victimRow.getByRole('button', { name: /^Ver detalle de / }).click();

  const card = page.getByRole('region', { name: 'Detalle de la cuenta' });
  await expect(card.getByText('Activa', { exact: true })).toBeVisible();
  // CA.1 de #53: el detalle trae fecha de registro, seguidores y posts.
  await expect(card.getByText('Fecha de registro')).toBeVisible();
  await expect(card.getByText('Seguidores')).toBeVisible();
  await expect(card.getByText('Posts', { exact: true })).toBeVisible();

  // Sin motivo el botón no se habilita.
  const blockButton = card.getByRole('button', { name: 'Bloquear usuario' });
  await expect(blockButton).toBeDisabled();

  const reason = `E2E #54: incumplimiento de términos (${new Date().toISOString()})`;
  await card.getByLabel('Motivo del bloqueo').fill(reason);
  await blockButton.click();

  const suspendResponse = page.waitForResponse(
    (candidate) => /\/admin\/users\/[^/]+\/suspend$/.test(candidate.url()) && candidate.request().method() === 'POST',
  );
  await card
    .getByRole('group', { name: 'Confirmación' })
    .getByRole('button', { name: 'Confirmar bloqueo' })
    .click();
  expect((await suspendResponse).status()).toBe(200);

  await expect(page.getByRole('status')).toContainText('quedó bloqueada');
  await expect(card.getByText('Bloqueada', { exact: true })).toBeVisible();
  await expect(card.getByText(reason)).toBeVisible();

  // 3. Expulsión inmediata (CA.2): los tokens que la víctima ya tenía dejan de servir.
  const afterAccess = await request.get(`${IDENTITY}/users/me`, { headers: victimAuth });
  expect(afterAccess.status()).toBe(401);

  const afterRefresh = await request.post(`${IDENTITY}/auth/refresh`, {
    data: { refreshToken: victimTokens.refreshToken },
  });
  expect([401, 403]).toContain(afterRefresh.status());

  // 4. Rechazo posterior: con la contraseña correcta, el login responde "Cuenta suspendida".
  const relogin = await apiLogin(request, '/auth/login', victim.identifier!, victim.password!);
  expect(relogin.status()).toBe(403);
  expect(await relogin.json()).toMatchObject({ error: 'Cuenta suspendida' });

  // 5. El admin la reactiva desde la UI. El afterAll lo vuelve a asegurar por API.
  await card.getByRole('button', { name: 'Reactivar cuenta' }).click();
  const reactivateResponse = page.waitForResponse(
    (candidate) =>
      /\/admin\/users\/[^/]+\/reactivate$/.test(candidate.url()) && candidate.request().method() === 'POST',
  );
  await card
    .getByRole('group', { name: 'Confirmación' })
    .getByRole('button', { name: 'Confirmar reactivación' })
    .click();
  expect((await reactivateResponse).status()).toBe(200);
  await expect(card.getByText('Activa', { exact: true })).toBeVisible();
});
