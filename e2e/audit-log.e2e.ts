import { expect, request as apiRequest, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Log de auditoría (udesa-x#55 / #167) contra el entorno desplegado.
 *
 * Un SUPERADMIN bloquea y reactiva por API a la cuenta víctima, con un motivo
 * único, y después verifica en /auditoria que las dos filas más recientes son
 * esa reactivación y ese bloqueo, con el motivo y el email del admin.
 * Credenciales por variables de entorno:
 * - E2E_ADMIN_IDENTIFIER / E2E_ADMIN_PASSWORD: un SUPERADMIN (la pantalla es solo suya).
 * - E2E_VICTIM_IDENTIFIER: la cuenta USER dedicada de admin-block.e2e.ts.
 *
 * Modifica la cuenta víctima, pero la deja activa antes y después de correr.
 * Cada corrida deja registros permanentes en el log: la tabla es inmutable.
 */

const admin = {
  identifier: process.env.E2E_ADMIN_IDENTIFIER,
  password: process.env.E2E_ADMIN_PASSWORD,
};
const victim = {
  identifier: process.env.E2E_VICTIM_IDENTIFIER,
};

const IDENTITY = '/api/identity';
const ADMIN_LOGIN = `${IDENTITY}/auth/admin/login`;

interface Tokens {
  accessToken: string;
}

interface AdminUser {
  id: string;
  status: 'ACTIVE' | 'SUSPENDED' | 'DELETED';
}

interface AdminAccount {
  id: string;
  email: string;
}

test.skip(
  !admin.identifier || !admin.password || !victim.identifier,
  'Faltan E2E_ADMIN_* o E2E_VICTIM_IDENTIFIER',
);

async function adminApiLogin(request: APIRequestContext) {
  const login = await request.post(ADMIN_LOGIN, {
    data: { identifier: admin.identifier!, password: admin.password! },
  });
  expect(login.status()).toBe(200);
  const { accessToken } = (await login.json()) as Tokens;
  return { accessToken, headers: { Authorization: `Bearer ${accessToken}` } };
}

async function lookupVictim(request: APIRequestContext, headers: Record<string, string>) {
  const lookup = await request.get(`${IDENTITY}/admin/users/lookup`, {
    headers,
    params: { q: victim.identifier! },
  });
  expect(lookup.status()).toBe(200);
  return (await lookup.json()) as AdminUser;
}

/**
 * Deja la cuenta víctima activa por API. Corre antes, por si una corrida
 * anterior se cortó con la cuenta bloqueada, y después, para que el test se
 * pueda repetir.
 */
async function ensureVictimActive(request: APIRequestContext) {
  const { headers } = await adminApiLogin(request);
  const user = await lookupVictim(request, headers);

  if (user.status === 'SUSPENDED') {
    const reactivate = await request.post(`${IDENTITY}/admin/users/${user.id}/reactivate`, { headers });
    expect(reactivate.status()).toBe(200);
  }

  await request.post(`${IDENTITY}/auth/logout`, { headers });
}

/**
 * Email real del admin: E2E_ADMIN_IDENTIFIER puede ser el handle. Se busca su
 * cuenta (el `sub` del token) en la lista de administradores.
 */
async function adminEmail(request: APIRequestContext, accessToken: string, headers: Record<string, string>) {
  const { sub } = JSON.parse(Buffer.from(accessToken.split('.')[1], 'base64url').toString()) as { sub: string };
  const response = await request.get(`${IDENTITY}/admin/admins`, { headers });
  expect(response.status()).toBe(200);
  const account = ((await response.json()) as AdminAccount[]).find((candidate) => candidate.id === sub);
  expect(account, 'la cuenta de E2E_ADMIN_* figura entre los administradores').toBeDefined();
  return account!.email;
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

test('el bloqueo y la reactivación de una cuenta quedan en el log de auditoría', async ({ page, request }) => {
  // 1. Por API: el SUPERADMIN bloquea y reactiva a la víctima con un motivo único.
  const { accessToken, headers } = await adminApiLogin(request);
  const email = await adminEmail(request, accessToken, headers);
  const target = await lookupVictim(request, headers);
  const reason = `E2E #55: auditoría (${new Date().toISOString()})`;

  const suspend = await request.post(`${IDENTITY}/admin/users/${target.id}/suspend`, {
    headers,
    data: { reason },
  });
  expect(suspend.status()).toBe(200);
  const reactivate = await request.post(`${IDENTITY}/admin/users/${target.id}/reactivate`, { headers });
  expect(reactivate.status()).toBe(200);
  await request.post(`${IDENTITY}/auth/logout`, { headers });

  // 2. En el Backoffice: Auditoría muestra las dos acciones arriba de todo.
  await adminLoginInUi(page);
  const auditResponse = page.waitForResponse(
    (candidate) => candidate.url().includes(`${IDENTITY}/admin/audit-logs`) && candidate.request().method() === 'GET',
  );
  await page.getByRole('navigation', { name: 'Secciones' }).getByRole('link', { name: 'Auditoría' }).click();
  expect((await auditResponse).status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Auditoría' })).toBeVisible();

  const rows = page.getByRole('table', { name: /Acciones administrativas/ }).locator('tbody').getByRole('row');
  const [reactivation, block] = [rows.nth(0).getByRole('cell'), rows.nth(1).getByRole('cell')];

  await expect(reactivation.nth(1)).toHaveText(email);
  await expect(reactivation.nth(2)).toHaveText('Reactivación de usuario');
  await expect(reactivation.nth(3)).toContainText(target.id);
  await expect(reactivation.nth(4)).toHaveText('—');

  await expect(block.nth(1)).toHaveText(email);
  await expect(block.nth(2)).toHaveText('Bloqueo de usuario');
  await expect(block.nth(3)).toContainText(target.id);
  await expect(block.nth(4)).toHaveText(reason);

  // Solo lectura (CA.2): la tabla no ofrece acciones sobre los registros.
  await expect(page.getByRole('table', { name: /Acciones administrativas/ }).getByRole('button')).toHaveCount(0);
});
