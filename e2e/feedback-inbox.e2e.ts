import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Bandeja de feedback (udesa-x#61 / #178) contra el entorno desplegado.
 *
 * Un usuario manda un reporte por API (#16) con un texto único; el admin lo
 * ve en `/feedback` con texto, usuario, dispositivo y fecha, lo marca como leído
 * (sigue en la bandeja) y después como resuelto (sale de la bandeja y aparece en
 * "Resueltos"). Credenciales por variables de entorno:
 * - E2E_ADMIN_IDENTIFIER / E2E_ADMIN_PASSWORD: un MODERATOR o SUPERADMIN.
 * - E2E_USER_IDENTIFIER / E2E_USER_PASSWORD: una cuenta USER con el email verificado.
 *
 * Cada corrida deja un reporte resuelto en la base: el feedback no se borra.
 * #16 admite dos reportes por hora por cuenta: si ya se usaron, el test se
 * saltea. Que el reporte sobreviva a la baja o el bloqueo del autor (CA.3) lo
 * prueba identity-service; acá no se toca ninguna cuenta.
 */

const admin = {
  identifier: process.env.E2E_ADMIN_IDENTIFIER,
  password: process.env.E2E_ADMIN_PASSWORD,
};
const user = {
  identifier: process.env.E2E_USER_IDENTIFIER,
  password: process.env.E2E_USER_PASSWORD,
};

const IDENTITY = '/api/identity';
const ADMIN_LOGIN = `${IDENTITY}/auth/admin/login`;

interface Tokens {
  accessToken: string;
}

test.skip(
  !admin.identifier || !admin.password || !user.identifier || !user.password,
  'Faltan E2E_ADMIN_* o E2E_USER_*',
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

test('un admin lee y resuelve un reporte de error y sale de la bandeja principal', async ({ page, request }) => {
  // 1. El usuario manda un reporte por API, con un texto único para encontrarlo.
  const message = `E2E bandeja ${Date.now()}: la app se cierra al abrir el perfil`;
  const userTokens = await apiLogin(request, '/auth/login', user.identifier!, user.password!);
  const userAuth = { Authorization: `Bearer ${userTokens.accessToken}` };
  const sent = await request.post(`${IDENTITY}/users/me/feedback`, {
    headers: userAuth,
    data: { content: message, platform: 'android', appVersion: 'e2e' },
  });
  test.skip(sent.status() === 429, 'La cuenta ya mandó dos reportes en la última hora (#16); volver a correr más tarde');
  expect(sent.status()).toBe(201);

  // 2. El admin lo ve en la bandeja (es el más nuevo, así que está en la primera página).
  await adminLoginInUi(page);
  await page.getByRole('navigation', { name: 'Secciones' }).getByRole('link', { name: 'Feedback' }).click();
  await expect(page.getByRole('heading', { name: 'Feedback y errores' })).toBeVisible();

  const card = page.getByRole('article').filter({ hasText: message });
  await expect(card).toBeVisible();
  await expect(card.getByText('Android · App e2e')).toBeVisible();
  await expect(card.getByText('Nuevo')).toBeVisible();

  // 3. Marcarlo como leído lo deja en la bandeja.
  await card.getByRole('button', { name: 'Marcar como leído' }).click();
  await expect(card.getByText('Leído')).toBeVisible();

  // 4. Resolverlo lo saca de la bandeja principal...
  const resolved = page.waitForResponse(
    (candidate) => /\/identity\/admin\/feedback\/[^/]+\/resolve$/.test(candidate.url()) && candidate.request().method() === 'POST',
  );
  await card.getByRole('button', { name: 'Marcar como resuelto' }).click();
  expect((await resolved).ok()).toBe(true);
  await expect(card).toHaveCount(0);

  // 5. ...pero se conserva en "Resueltos".
  await page.getByRole('button', { name: 'Resueltos' }).click();
  const archived = page.getByRole('article').filter({ hasText: message });
  await expect(archived).toBeVisible();
  await expect(archived.getByText('Resuelto')).toBeVisible();

  await request.post(`${IDENTITY}/auth/logout`, { headers: userAuth });
});
