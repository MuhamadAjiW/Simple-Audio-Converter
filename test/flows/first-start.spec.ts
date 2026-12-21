import { accept, expect, modelPath, test } from "../support/app.ts";

test("a first start shows the license, downloads the models and opens Speak", async ({ app, host, page }) => {
  await app.start();
  await expect(page.getByRole("heading", { name: "Before you start" })).toBeVisible();
  await expect(page.locator(".terms .text")).toContainText("Apache License");
  await expect(page.getByRole("tab", { name: "License" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Notices" }).click();
  await expect(page.getByRole("tab", { name: "Notices" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "License" })).toHaveAttribute("aria-selected", "false");
  await expect(page.locator(".terms .text")).toContainText("ships with the third-party software and models listed below");

  await accept(page);
  await expect(page.getByRole("heading", { name: "Setting up" })).toBeVisible();
  for (const name of ["Speak", "Convert", "Clean"]) await expect(page.locator(".setup .item", { hasText: name })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Speak", exact: true })).toBeVisible();
  for (const model of app.models) expect(host.seen.filter(({ path }) => path === modelPath(model))).toHaveLength(1);

  await app.restart();
  await expect(page.getByRole("heading", { name: "Speak", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Before you start" })).toBeHidden();
  for (const model of app.models) expect(host.seen.filter(({ path }) => path === modelPath(model))).toHaveLength(1);
});

test("declining the license stops the app", async ({ app, page }) => {
  await app.start();
  await page.getByRole("button", { name: "Decline" }).click();
  await expect(page.getByRole("heading", { name: "You can close this tab." })).toBeVisible();
  expect(await app.exited()).toBe(0);
});
