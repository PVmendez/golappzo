import { defineConfig, devices } from '@playwright/test'

// PW_PORT permite correr dos copias del repo a la vez (worktrees) sin chocar.
const puerto = Number(process.env.PW_PORT ?? 5173)

export default defineConfig({
  testDir: 'tests/e2e',
  use: {
    baseURL: `http://localhost:${puerto}`,
    trace: 'off',
    // En entornos con Chromium preinstalado (ej. sesiones cloud) apuntar con PW_CHROMIUM_PATH.
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  projects: [{ name: 'celular', use: { ...devices['Pixel 7'] } }],
  webServer: { command: `npm run dev -- --port ${puerto} --strictPort`, url: `http://localhost:${puerto}`, reuseExistingServer: true },
})
