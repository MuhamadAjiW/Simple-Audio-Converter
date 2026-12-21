import { expect, test } from "../support/app.ts";

test("speech settings are saved and come back after a restart, until Reset", async ({ app, page }) => {
  await app.ready();
  const saved = () => page.waitForResponse((response) => response.url().endsWith("/api/settings") && response.request().method() === "PUT");
  await page.getByRole("button", { name: "Speech settings" }).click();
  const sheet = page.locator(".sheet");
  await sheet.getByRole("button", { name: "Description only" }).click();
  await sheet.getByLabel("Seed").fill("1234");
  const quality = sheet.getByRole("slider").nth(1);
  await quality.fill("20");
  await expect(sheet).toContainText("20 steps");
  const done = saved();
  await page.getByPlaceholder("Describe the voice, such as calm and slow").fill("calm and slow");
  await done;

  await app.restart();
  await page.getByRole("button", { name: "Speech settings" }).click();
  await expect(sheet.getByLabel("Seed")).toHaveValue("1234");
  await expect(sheet).toContainText("20 steps");
  await expect(sheet.getByRole("button", { name: "Description only" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByPlaceholder("Describe the voice, such as calm and slow")).toHaveValue("calm and slow");

  const reset = saved();
  await sheet.getByRole("button", { name: "Reset" }).click();
  await reset;
  await expect(sheet.getByLabel("Seed")).toHaveValue("42");
  await expect(sheet).toContainText("10 steps");
  await expect(sheet.getByRole("button", { name: "Sample" })).toHaveAttribute("aria-pressed", "true");
});

test("the page opened last comes back after a reload", async ({ app, page }) => {
  await app.ready();
  await page.getByRole("button", { name: "Clean" }).click();
  await expect(page.getByRole("heading", { name: "Clean", exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Clean", exact: true })).toBeVisible();
});

test("the license and notices open from help and close back to the same page", async ({ app, page }) => {
  await app.ready();
  await page.getByRole("button", { name: "Convert" }).click();
  await page.getByRole("button", { name: "Help and credits" }).click();
  await page.locator(".help .notices").click();
  await expect(page.getByRole("heading", { name: "License and notices" })).toBeVisible();
  await expect(page.locator(".terms .text")).toContainText("Apache License");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Convert", exact: true })).toBeVisible();
});
