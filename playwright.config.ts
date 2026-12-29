import { defineConfig } from '@playwright/test';

// Mobile E2E smoke: 390x844 portrait phone (iPhone 14/15 class viewport),
// touch enabled. Run: npm run test:e2e
// First time locally: npx playwright install chromium
// (set PLAYWRIGHT_BROWSERS_PATH=.playwright-browsers to keep it project-local).
export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 ' +
      '(KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36',
  },
  webServer: {
    command: 'npm run build:web && npx vite preview --port 4173 --strictPort --host 127.0.0.1',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
