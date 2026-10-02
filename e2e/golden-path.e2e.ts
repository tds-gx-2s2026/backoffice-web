import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

/**
 * Golden path del Backoffice (udesa-x#205) contra el entorno desplegado.
 *
 * Las credenciales llegan por variables de entorno y nunca se commitean:
 * - E2E_ADMIN_IDENTIFIER / E2E_ADMIN_PASSWORD: un SUPERADMIN existente.
 * - E2E_USER_IDENTIFIER / E2E_USER_PASSWORD: un usuario común (rol USER).
 *
 * Sólo lee datos y descarga el CSV: no crea ni modifica cuentas, así que se
 * puede repetir sin limpieza manual.
 */

const admin = {
  identifier: process.env.E2E_ADMIN_IDENTIFIER,
  password: process.env.E2E_ADMIN_PASSWORD,
};
const regularUser = {
  identifier: process.env.E2E_USER_IDENTIFIER,
  password: process.env.E2E_USER_PASSWORD,
};

const ADMIN_LOGIN = '/api/identity/auth/admin/login';

async function submitLogin(page: Page, identifier: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Email o usuario').fill(identifier);
  await page.getByLabel('Contraseña').fill(password);
  const response = page.waitForResponse(
    (candidate) => candidate.url().endsWith(ADMIN_LOGIN) && candidate.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Ingresar' }).click();
  return response;
}

test('sin sesión, las pantallas protegidas mandan al login', async ({ page }) => {
  for (const path of ['/', '/administradores']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { name: /Ingreso de administradores/ })).toBeVisible();
  }
});

test('un usuario común no puede entrar al Backoffice', async ({ page }) => {
  test.skip(
    !regularUser.identifier || !regularUser.password,
    'Faltan E2E_USER_IDENTIFIER y E2E_USER_PASSWORD',
  );

  const response = await submitLogin(page, regularUser.identifier!, regularUser.password!);

  expect(response.status()).toBe(403);
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});

test('golden path del superadmin: login, administradores, exportación y logout', async ({
  page,
  request,
}) => {
  test.skip(!admin.identifier || !admin.password, 'Faltan E2E_ADMIN_IDENTIFIER y E2E_ADMIN_PASSWORD');

  // Login real: Gateway -> Identity -> Postgres.
  const loginResponse = await submitLogin(page, admin.identifier!, admin.password!);
  expect(loginResponse.status()).toBe(200);
  const { accessToken } = (await loginResponse.json()) as { accessToken: string };

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText('Rol: SUPERADMIN')).toBeVisible();

  // Pantalla protegida por rol y lectura real contra la base de Identity.
  const adminsResponse = page.waitForResponse(
    (candidate) =>
      candidate.url().endsWith('/api/identity/admin/admins') && candidate.request().method() === 'GET',
  );
  await page.getByRole('link', { name: 'Gestión de administradores' }).click();
  expect((await adminsResponse).status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Gestión de administradores' })).toBeVisible();
  // La cuenta con la que se ingresó figura en el listado (por email o handle).
  await expect(
    page.getByRole('row').filter({ hasText: admin.identifier!.replace(/^@/, '') }),
  ).toHaveCount(1);

  // Acción administrativa de Sprint 7: exportación CSV (#57).
  await page.getByRole('navigation', { name: 'Secciones' }).getByRole('link', { name: 'Inicio', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar CSV' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('usuarios.csv');
  const csv = (await readFile(await file.path(), 'utf8')).replace(/^﻿/, '');
  const [header, ...rows] = csv.trim().split(/\r?\n/);
  // Identity cita cada campo (RFC 4180): se comparan los valores, no el texto crudo.
  const columns = header.split(',').map((field) => field.replace(/^"|"$/g, '').replace(/""/g, '"'));
  expect(columns).toEqual(['ID', 'Handle', 'Email', 'Estado', 'Fecha de Registro']);
  expect(rows.length).toBeGreaterThan(0);

  // Logout: la UI vuelve al login y el token anterior deja de servir.
  const logoutResponse = page.waitForResponse((candidate) =>
    candidate.url().endsWith('/api/identity/auth/logout'),
  );
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  expect((await logoutResponse).ok()).toBe(true);
  await expect(page).toHaveURL(/\/login$/);
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);

  const afterLogout = await request.get('/api/identity/users/me', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  expect(afterLogout.status()).toBe(401);
});
