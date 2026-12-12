import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: './tests/browser',
  fullyParallel: false,
  workers: 1,
  timeout: 45000,
  expect: { timeout: 15000 },
  use: { baseURL: 'http://127.0.0.1:8081', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'Desktop Chrome', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 1000 } } },
    { name: 'Pixel 7', use: { ...devices['Pixel 7'] } },
  ],
  webServer: { command: 'npx expo start --web --port 8081', url: 'http://127.0.0.1:8081', reuseExistingServer: true, timeout: 120000 },
});
