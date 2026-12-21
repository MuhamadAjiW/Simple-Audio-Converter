import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "test/flows",
  forbidOnly: true,
  // Each test runs a server and a browser, so two at a time keeps memory in check.
  workers: 2,
  reporter: process.env.CI ? "github" : "list",
  use: { channel: "chrome", headless: true, trace: "retain-on-failure" },
});
