/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { resolveIdentityBase } from './src/api/gatewayBase.ts'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Los valores VITE_* se inlinean en el bundle, así que la config queda
  // congelada en build time: un valor inválido (o ausente) no se puede
  // detectar reiniciando nada, ya viajó al navegador. Por eso se valida acá y
  // `npm run build` falla en rojo — incluido CI — en vez de publicar un bundle
  // que le pegue directo a Identity y se saltee el Gateway (#202).
  resolveIdentityBase(loadEnv(mode, process.cwd(), 'VITE_'))

  return {
    plugins: [react()],
    // 8082 es el origen que hay que habilitar en CORS_ORIGINS del Gateway
    // (ver README): el Gateway rechaza todo origen que no esté en esa lista.
    server: {
      port: 8082,
    },
    test: {
      environment: 'jsdom',
      globals: true,
      setupFiles: './src/test/setup.ts',
      // Gate de cobertura (udesa-x#220): `npm run test:coverage` falla por
      // debajo del 85% en cualquiera de las 4 métricas. Se mide todo `src`
      // salvo los tests, su soporte y el bootstrap de React (`main.tsx`).
      coverage: {
        provider: 'v8',
        reporter: ['text', 'json-summary'],
        include: ['src/**/*.{ts,tsx}'],
        exclude: [
          'src/**/*.test.{ts,tsx}',
          'src/test/**',
          'src/auth/AuthContextTestProvider.tsx',
          'src/main.tsx',
          'src/vite-env.d.ts',
        ],
        thresholds: {
          statements: 85,
          branches: 85,
          functions: 85,
          lines: 85,
        },
      },
    },
  }
})
