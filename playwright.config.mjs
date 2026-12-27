import { defineConfig } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 8790;
// Workers load this file too, so the folder is shared through the environment.
process.env.TIZA_TEST_DATA ??= mkdtempSync(join(tmpdir(), 'tiza-test-'));

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 15_000,
  workers: 1, // every test shares the same server and settings
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1366, height: 768 },
    locale: 'en-US',
    actionTimeout: 4_000,
    contextOptions: { reducedMotion: 'reduce' },
    permissions: ['clipboard-read', 'clipboard-write'],
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `python3 -m tiza --server-only --port ${PORT} --data "${process.env.TIZA_TEST_DATA}"`,
    port: PORT,
  },
});
