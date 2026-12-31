import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { loadEnvFile } from "node:process";
import { defineConfig, devices } from "@playwright/test";

const e2eEnvPath = resolve(__dirname, ".env.e2e");
// VS Code tasks do not inherit exports from an interactive terminal.
if (existsSync(e2eEnvPath)) {
  loadEnvFile(e2eEnvPath);
}

const localBaseURL = "http://localhost:3000";
const externalBaseURL = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: "./e2e/specs",
  testMatch: "**/*.spec.ts",
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: externalBaseURL ?? localBaseURL,
    actionTimeout: 8_000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 800 },
      },
    },
  ],
  webServer: externalBaseURL
    ? undefined
    : [
        {
          command: "node e2e/fixtures/mock-llm-server.ts",
          url: "http://127.0.0.1:4000/v1/models",
        },
        {
          command: "node e2e/fixtures/mock-mcp-server.ts",
          url: "http://127.0.0.1:4001/__e2e/counters",
        },
        {
          command: "pnpm run start",
          url: `${localBaseURL}/auth/login`,
          reuseExistingServer: true,
          env: {
            ALLOW_PRIVATE_NETWORK_MCP: "true",
            RAG_MODE: "hybrid",
            RATE_LIMIT_CHAT_RPM: "200",
            RATE_LIMIT_UPLOAD_RPM: "200",
          },
        },
      ],
});
