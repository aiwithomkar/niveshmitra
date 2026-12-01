import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:5162';

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  use: { baseURL, channel: process.env.PLAYWRIGHT_CHANNEL || undefined },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 5162 --strictPort',
    url: baseURL + '/',
    env: { BHAROSA_SECRET_KEY: '' },
    reuseExistingServer: false
  }
});
