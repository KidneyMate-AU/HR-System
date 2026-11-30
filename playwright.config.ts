import { existsSync } from "node:fs";
import { config } from "dotenv";
import { defineConfig, devices } from "@playwright/test";

if (existsSync(".env.local")) config({ path: ".env.local", quiet: true });

const staffOrigin = process.env.NEXT_PUBLIC_STAFF_ORIGIN ?? "http://staff.localhost:3000";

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
    command: "npm run build && npm run start",
    url: staffOrigin,
    reuseExistingServer: false,
    timeout: 180_000,
    stdout: "ignore",
    stderr: "pipe",
  },
});
