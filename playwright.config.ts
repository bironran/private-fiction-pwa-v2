import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';

const installed = '/usr/bin/google-chrome';
export default defineConfig({
  testDir: 'tests/browser',
  fullyParallel: true,
  workers: 3,
  use: {
    baseURL: 'http://127.0.0.1:4197',
    launchOptions: { executablePath: existsSync(installed) ? installed : undefined },
  },
  webServer: { command: 'npm run preview -- --host 127.0.0.1 --port 4197 --strictPort', url: 'http://127.0.0.1:4197', reuseExistingServer: !process.env.CI },
});
