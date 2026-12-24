import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests",
  workers: 1,
  reporter: "list",
  timeout: 20_000,
  expect: { timeout: 3_000 },
  use: { baseURL: "http://localhost:4360" },
  webServer: [
    {
      command: "node server/server.ts 4360",
      url: "http://localhost:4360/test/log",
    },
  ],
});
