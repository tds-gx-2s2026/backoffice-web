import { defineConfig, devices } from '@playwright/test';

// Golden path E2E del Backoffice (udesa-x#205): un navegador real contra el
// entorno desplegado (S3/CloudFront + Gateway + servicios en EKS). No corre en
// cada PR: se ejecuta a mano o antes de un release (ver README).
export default defineConfig({
  testDir: './e2e',
  // `.e2e.ts` y no `.spec.ts`: Vitest levantaría estos archivos como unit tests.
  testMatch: '**/*.e2e.ts',
  // Los escenarios comparten la cuenta admin: en serie no se pisan las sesiones.
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]],
  outputDir: 'test-results',
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'https://tds-group-2.tds-linar.udesa.edu.ar',
    // Evidencia ante un fallo (#185): trace navegable, screenshot y video.
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
