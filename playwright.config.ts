import { existsSync } from "node:fs";
import { config } from "dotenv";
import { defineConfig, devices } from "@playwright/test";

if (existsSync(".env.local")) config({ path: ".env.local", quiet: true });

// PORT and the portal origins default to the .env.local values, so a plain run is unchanged.
// Set all three to run beside a dev server, e.g. PORT=3200 with the origins on port 3200.
const port = process.env.PORT ?? "3000";
const staffOrigin = process.env.NEXT_PUBLIC_STAFF_ORIGIN ?? `http://staff.localhost:${port}`;

export default defineConfig({
  testDir: "./e2e",
  // Maps `server-only` to the test stub so specs can set up data with the server modules.
  tsconfig: "./e2e/tsconfig.json",
  // The tests mutate shared database state (org name, departments, rate limits).
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [["list"]],
  timeout: 120_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: staffOrigin,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: `npm run build && npm run start -- -p ${port}`,
    url: staffOrigin,
    reuseExistingServer: false,
    timeout: 180_000,
    // Lets the Phase 3 spec call the evaluation endpoint.
    env: { CRON_SECRET: "e2e-cron-secret" },
    stdout: "ignore",
    stderr: "pipe",
  },
});
