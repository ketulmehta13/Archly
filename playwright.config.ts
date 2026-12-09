import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests against a production build (`next start`), with the
 * in-memory store and the offline mock AI so runs are deterministic and need
 * no secrets. Run `npm run build` first (`npm run e2e` does both).
 */

const PORT = Number(process.env.E2E_PORT ?? 3210);

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    command: `npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      DRAFTDB_STORE: "memory",
      MOCK_AI: "1",
      AUTH_SECRET: "e2e-only-secret-not-used-anywhere-else-0123456789",
      APP_BASE_URL: `http://localhost:${PORT}`,
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
