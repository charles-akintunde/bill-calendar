import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4179';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  reporter: [['list']],
  use: {
    baseURL,
    locale: 'en-CA',
    timezoneId: 'America/Toronto',
    colorScheme: 'light',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        browserName: 'chromium',
        launchOptions: { args: process.env.PW_BROWSER_LANG ? [`--lang=${process.env.PW_BROWSER_LANG}`] : [] },
      },
    },
  ],
  webServer: {
    command: 'node scripts/serve.mjs',
    url: baseURL,
    reuseExistingServer: false,
  },
});
