import { defineConfig, devices } from '@playwright/test'

const port=process.env.CLIPMENTOR_WEB_TEST_PORT??'15174'

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  expect: { timeout: 8_000 },
  fullyParallel: true,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `npm run dev -- --host 127.0.0.1 --port ${port} --strictPort --no-open`,
    url: `http://127.0.0.1:${port}`,
    env: { CLIPMENTOR_PROJECT_ID: 'test-fixture', CLIPMENTOR_BACKEND_PORT: '15399' },
    reuseExistingServer: false,
    timeout: 120_000,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
})
