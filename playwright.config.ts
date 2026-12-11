import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 45_000,
  use: { baseURL: 'http://localhost:1420', colorScheme: 'dark', viewport: { width: 1280, height: 800 } },
  webServer: { command: 'pnpm dev', url: 'http://localhost:1420', reuseExistingServer: true },
});
