import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { defineConfig, devices } from "@playwright/test";

// The local Worker reads .env, and with credentials it calls a real, billed model.
if (existsSync(".env")) {
  const env = parseEnv(readFileSync(".env", "utf8"));
  if (env.AI_ACCOUNT_ID || env.AI_API_TOKEN || env.AI_GATEWAY_ID) {
    throw new Error(
      "Clear the AI_* values in .env and restart the dev servers before the e2e tests.",
    );
  }
}

const chatUrl = `http://localhost:${process.env.CHAT_PORT || 5173}`;

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : 4,
  reporter: "html",
  // One set of pictures, made with the Linux browser that CI uses (scripts/update-screenshots.sh).
  snapshotPathTemplate: "{testDir}/screenshots/{arg}{ext}",
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.0005, animations: "disabled" } },
  use: {
    baseURL: chatUrl,
    // The tests look for English texts.
    locale: "en-US",
    trace: "on-first-retry",
  },

  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "phone",
      testMatch: ["chat.spec.ts", "files.spec.ts"],
      use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 } },
    },
  ],

  webServer: {
    command: "docker compose up --build",
    url: `${chatUrl}/api/health`,
    timeout: 300000,
    reuseExistingServer: true,
  },
});
