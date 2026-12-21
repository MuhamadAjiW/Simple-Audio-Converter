import { accept, expect, modelPath, stored, test } from "../support/app.ts";

test("a lost connection stops the download, and Retry carries on from where it stopped", async ({ app, host, page }) => {
  const [first, second] = app.models;
  host.answer(modelPath(second!), { body: second!.bytes, cut: 16 * 1024, until: () => stored(app, second!, 16 * 1024) });
  await app.start();
  await accept(page);

  await expect(page.getByRole("alert")).toContainText("could not be reached. Check the internet connection.");
  await expect(page.locator(".setup")).toContainText("Nothing downloaded is lost");
  await expect(page.locator(".setup .item", { hasText: "Speak" }).locator(".state")).toHaveClass(/done/);

  host.answer(modelPath(second!), { body: second!.bytes });
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByRole("heading", { name: "Speak", exact: true })).toBeVisible();
  const resumed = host.seen.filter(({ path }) => path === modelPath(second!)).at(-1);
  expect(Number(/^bytes=(\d+)-$/.exec(resumed?.range ?? "")?.[1])).toBeGreaterThan(0);
  expect(host.seen.filter(({ path }) => path === modelPath(first!))).toHaveLength(1);
});

test("a damaged download is deleted, and Retry downloads it again", async ({ app, host, page }) => {
  const last = app.models.at(-1)!;
  host.answer(modelPath(last), { body: new Uint8Array(last.bytes.length) });
  await app.start();
  await accept(page);

  await expect(page.getByRole("alert")).toContainText("arrived damaged and was deleted. Retry downloads it again.");
  await expect(page.locator(".setup")).not.toContainText("Nothing downloaded is lost");

  host.answer(modelPath(last), { body: last.bytes });
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByRole("heading", { name: "Speak", exact: true })).toBeVisible();
  expect(host.seen.filter(({ path }) => path === modelPath(last)).at(-1)?.range).toBeUndefined();
});

test("a model host that refuses the download says how it answered", async ({ app, host, page }) => {
  const [model] = app.models;
  host.answer(modelPath(model!), { status: 503, body: "Unavailable" });
  await app.start();
  await accept(page);
  await expect(page.getByRole("alert")).toContainText("answered 503.");
});
