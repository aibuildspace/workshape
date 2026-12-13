import { defineConfig, devices } from "@playwright/test";
import { join } from "node:path";
import { tmpdir } from "node:os";

const directory = process.env.WORKSHAPE_E2E_DIRECTORY;
const port = Number(process.env.WORKSHAPE_E2E_PORT);
if (!directory?.startsWith(join(tmpdir(), "workshape-browser-")) ||
  process.env.WORKSHAPE_DB !== join(directory, "fixture.sqlite") || !Number.isInteger(port) || port < 1024) {
  throw new Error("Use npm run test:browser to create an isolated browser-test database.");
}
const baseURL = `http://127.0.0.1:${port}`;
export default defineConfig({
  testDir: "./tests/browser", fullyParallel: false, workers: 1, retries: 0,
  forbidOnly: Boolean(process.env.CI), timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: { baseURL, actionTimeout: 15_000, navigationTimeout: 20_000,
    trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: { command: `node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port ${port}`,
    url: `${baseURL}/login`, reuseExistingServer: false, timeout: 60_000 },
});
