/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // identity-service ya tiene http://localhost:8082 habilitado en su CORS
  // (SecurityConfig.corsConfigurationSource), así que el dev server usa ese
  // puerto para no tener que tocar el backend.
  server: {
    port: 8082,
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/test/setup.ts',
  },
})
