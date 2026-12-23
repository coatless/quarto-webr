import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/_e2e',
  timeout: 180000,
  expect: { timeout: 120000 },
  retries: 1,
  use: { headless: true },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' } },
    // These run the few tests that are about differences between browsers.
    { name: 'firefox', use: { browserName: 'firefox' }, grep: /@every-browser/ },
    { name: 'webkit', use: { browserName: 'webkit' }, grep: /@every-browser/ },
  ],
})
