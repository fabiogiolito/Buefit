import { defineConfig } from "@playwright/test";

/* Corre com `npm run test:e2e`, que prepara a base de dados e o servidor (scripts/e2e.ts). */
export default defineConfig({
  testDir: "e2e",
  outputDir: "test-results",
  workers: 1, // os cenários partilham a base de dados: o 2 confirma o pedido do 1
  forbidOnly: true,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: "list",
  use: { actionTimeout: 10_000, navigationTimeout: 15_000, baseURL: process.env.E2E_URL, channel: "chrome", locale: "pt-PT", timezoneId: "Europe/Lisbon", reducedMotion: "reduce", trace: "retain-on-failure" },
  projects: [
    { name: "390", use: { viewport: { width: 390, height: 844 } } },
    { name: "1280", use: { viewport: { width: 1280, height: 900 } } },
  ],
});
