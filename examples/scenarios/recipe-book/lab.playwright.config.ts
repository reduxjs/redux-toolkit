import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "lab",
  workers: 1,
  reporter: "list",
  webServer: [
    {
      command: "pnpm exec vite --config vite.lab.config.ts",
      url: "http://localhost:4361",
    },
    {
      command: "pnpm exec vite preview --config vite.lab.config.ts",
      url: "http://localhost:4362",
    },
  ],
});
