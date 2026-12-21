import { expect, test } from "../support/app.ts";

test("a page on another site can't accept the license or quit the app", async ({ app, host, page }) => {
  await app.start();
  host.answer("/elsewhere", { body: "<!doctype html><title>Elsewhere</title><p>Another site</p>", type: "text/html" });
  await page.goto(`${host.url}/elsewhere`);
  await page.evaluate(async (url) => {
    for (const path of ["api/terms", "api/setup", "api/quit"]) await fetch(url + path, { method: "POST", mode: "no-cors" });
  }, app.url());

  await page.goto(app.url());
  await expect(page.getByRole("heading", { name: "Before you start" })).toBeVisible();
  await expect(page.locator(".terms .text")).toContainText("Apache License");
});

test("a request sent under another host name is refused", async ({ app, page }) => {
  await app.ready();
  const rebound = await page.request.get(`${app.url()}api/settings`, { headers: { host: "rebound.example" } });
  expect(rebound.status()).toBe(403);
  const own = await page.request.get(`${app.url()}api/settings`);
  expect(own.status()).toBe(200);
});
