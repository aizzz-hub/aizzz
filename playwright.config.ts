import { defineConfig } from '@playwright/test'
const baseURL = 'http://127.0.0.1:4321'
export default defineConfig({
  testDir: './tests/browser',
  use: {
    baseURL,
    ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}),
  },
  webServer: {
    reuseExistingServer: !process.env.CI,
    command: 'npm run preview -- --host 127.0.0.1 --port 4321',
    url: baseURL,
    timeout: 30000,
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1320, height: 900 } } },
    {
      name: 'mobile',
      use: { viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true },
    },
  ],
})
