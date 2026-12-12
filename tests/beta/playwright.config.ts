import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  workers: 1,
  timeout: 90_000,
  use: {
    baseURL: process.env.PF_PAIRED_ORIGIN ?? 'http://127.0.0.1:4198',
    launchOptions: { executablePath: existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined },
  },
});
