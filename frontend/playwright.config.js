import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './test/e2e', timeout: 60000, workers: 1, reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:4180', screenshot: 'only-on-failure', trace: 'retain-on-failure', geolocation: { latitude: 0, longitude: 0, accuracy: 20 }, permissions: ['geolocation'] },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium', launchOptions: { executablePath: process.env.CHROMIUM_PATH || '/opt/google/chrome/chrome', args: ['--no-sandbox'] } } },
    { name: 'firefox', use: { browserName: 'firefox' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
  webServer: [
    { command: 'node test/e2e/fixture-server.mjs', url: 'http://127.0.0.1:5077/health', reuseExistingServer: false },
    { command: 'npm run preview:test', url: 'http://127.0.0.1:4180', reuseExistingServer: false, env: { GEOGUARD_PROXY_TARGET: 'http://127.0.0.1:5077' } },
  ],
});
