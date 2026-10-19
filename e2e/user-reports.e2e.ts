import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Gestión de denuncias de usuarios (udesa-x#56 / #166) contra el entorno desplegado.
 *
 * Un usuario denuncia a otro por API, el admin resuelve el caso desde el
 * Backoffice y se verifica que deja de figurar entre los pendientes. Credenciales
 * por variables de entorno:
 * - E2E_ADMIN_IDENTIFIER / E2E_ADMIN_PASSWORD: un MODERATOR o SUPERADMIN.
 * - E2E_REPORTER_IDENTIFIER / E2E_REPORTER_PASSWORD: cuenta USER dedicada que denuncia.
 * - E2E_REPORTED_IDENTIFIER / E2E_REPORTED_PASSWORD: cuenta USER dedicada que es denunciada.
 *   Ambas con el email verificado.
 *
 * Una misma pareja sólo puede denunciar una vez cada 24 h: si el denunciante ya
 * denunció a esa cuenta, el test se saltea y hay que volver a correrlo al día siguiente.
 */

const admin = {
  identifier: process.env.E2E_ADMIN_IDENTIFIER,
  password: process.env.E2E_ADMIN_PASSWORD,
};
const reporter = {
  identifier: process.env.E2E_REPORTER_IDENTIFIER,
  password: process.env.E2E_REPORTER_PASSWORD,
};
const reported = {
  identifier: process.env.E2E_REPORTED_IDENTIFIER,
  password: process.env.E2E_REPORTED_PASSWORD,
};

const IDENTITY = '/api/identity';
const SOCIAL = '/api/social';
const ADMIN_LOGIN = `${IDENTITY}/auth/admin/login`;

interface Tokens {
  accessToken: string;
  refreshToken: string;
}

interface AdminUser {
  id: string;
  username: string;
}

interface CasesPage {
  items: { reportedId: string }[];
  hasNext: boolean;
}

test.skip(
  !admin.identifier ||
    !admin.password ||
    !reporter.identifier ||
    !reporter.password ||
    !reported.identifier ||
    !reported.password,
  'Faltan E2E_ADMIN_*, E2E_REPORTER_* o E2E_REPORTED_*',
);

async function apiLogin(request: APIRequestContext, path: string, identifier: string, password: string) {
  const response = await request.post(`${IDENTITY}${path}`, { data: { identifier, password } });
  expect(response.status()).toBe(200);
  return (await response.json()) as Tokens;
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

/** Recorre todas las páginas de casos pendientes: el caso podría no estar en la primera. */
async function pendingCaseIds(request: APIRequestContext, headers: Record<string, string>) {
  const ids: string[] = [];
  for (let page = 0; ; page += 1) {
    const response = await request.get(`${SOCIAL}/admin/reports/cases`, { headers, params: { page } });
    expect(response.status()).toBe(200);
    const body = (await response.json()) as CasesPage;
    ids.push(...body.items.map((item) => item.reportedId));
    if (!body.hasNext) {
      return ids;
    }
  }
}

test('un admin resuelve un caso de denuncias y deja de figurar entre los pendientes', async ({ page, request }) => {
  // 1. El admin ubica por API la cuenta denunciada.
  const adminTokens = await apiLogin(request, '/auth/admin/login', admin.identifier!, admin.password!);
  const adminAuth = { Authorization: `Bearer ${adminTokens.accessToken}` };
  const lookup = await request.get(`${IDENTITY}/admin/users/lookup`, {
    headers: adminAuth,
    params: { q: reported.identifier! },
  });
  expect(lookup.status()).toBe(200);
  const target = (await lookup.json()) as AdminUser;

  // 2. El denunciante la denuncia por API (201), salvo que ya lo haya hecho hoy (409).
  const reporterTokens = await apiLogin(request, '/auth/login', reporter.identifier!, reporter.password!);
  const reporterAuth = { Authorization: `Bearer ${reporterTokens.accessToken}` };
  const report = await request.post(`${SOCIAL}/reports/${target.id}`, {
    headers: reporterAuth,
    data: { reason: 'SPAM' },
  });
  test.skip(
    report.status() === 409,
    'El denunciante ya denunció a esta cuenta en las últimas 24 h; volver a correr mañana',
  );
  expect(report.status()).toBe(201);

  // 3. El admin resuelve el caso desde la UI. Se asume que el caso está en la
  // primera página: en el entorno de pruebas casi no hay otros casos pendientes.
  await adminLoginInUi(page);
  await page.getByRole('navigation', { name: 'Secciones' }).getByRole('link', { name: 'Denuncias' }).click();
  await expect(page.getByRole('heading', { name: 'Denuncias' })).toBeVisible();

  const caseCard = page.getByRole('region', { name: `Caso de ${target.username}` });
  await expect(caseCard).toBeVisible();
  await caseCard.getByRole('button', { name: 'Resolver caso' }).click();

  const resolveResponse = page.waitForResponse(
    (candidate) => /\/admin\/reports\/cases\/[^/]+\/resolve$/.test(candidate.url()) && candidate.request().method() === 'POST',
  );
  await caseCard.getByRole('button', { name: 'Confirmar resolución' }).click();
  expect((await resolveResponse).ok()).toBe(true);
  await expect(caseCard).toHaveCount(0);

  // 4. Por API, la cuenta ya no figura en ninguna página de casos pendientes.
  expect(await pendingCaseIds(request, adminAuth)).not.toContain(target.id);

  // 5. Se cierran las dos sesiones abiertas por API.
  await request.post(`${IDENTITY}/auth/logout`, { headers: reporterAuth });
  await request.post(`${IDENTITY}/auth/logout`, { headers: adminAuth });
});
