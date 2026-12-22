import ar from "../../src/web/i18n/locales/ar.json" with { type: "json" };
import de from "../../src/web/i18n/locales/de.json" with { type: "json" };
import { expect, test } from "../support/app.ts";

test("the language picker opens from the license screen, searches, and closes with Escape", async ({ app, page }) => {
  await app.start();
  const pill = page.getByRole("button", { name: "Language: English" });
  await pill.click();
  const search = page.getByRole("combobox", { name: "Search languages" });
  await expect(search).toBeFocused();
  const list = page.getByRole("listbox", { name: "Languages" });
  await expect(list.getByRole("option", { name: "English" })).toHaveAttribute("aria-selected", "true");

  await search.fill("zzz");
  await expect(page.getByText("No language matches.")).toBeVisible();
  await expect(list.getByRole("option")).toHaveCount(0);
  await search.fill("ÉNG");
  await expect(list.getByRole("option", { name: "English" })).toBeVisible();
  await expect(page.getByText("No language matches.")).toBeHidden();

  await search.press("Escape");
  await expect(list).toBeHidden();
  await expect(pill).toBeFocused();
  await expect(page.getByRole("heading", { name: "Before you start" })).toBeVisible();
});

test("a chosen language changes the page, and comes back after a reload", async ({ app, page }) => {
  await app.start();
  await page.getByRole("button", { name: "Language: English" }).click();
  await page.getByRole("combobox", { name: "Search languages" }).fill("german");
  await page.getByRole("combobox", { name: "Search languages" }).press("Enter");
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await expect(page.getByRole("heading", { name: de["Before you start"] })).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await expect(page.getByRole("heading", { name: de["Before you start"] })).toBeVisible();
  await expect(page.getByRole("button", { name: /Deutsch/ })).toBeVisible();
});

test("a right-to-left language turns the page around", async ({ app, page }) => {
  await app.start();
  await page.getByRole("button", { name: "Language: English" }).click();
  await page.getByRole("combobox", { name: "Search languages" }).fill("arabic");
  await page.getByRole("combobox", { name: "Search languages" }).press("Enter");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  const title = page.getByRole("heading", { name: ar["Before you start"] });
  await expect(title).toBeVisible();
  const gaps = await title.evaluate((heading) => {
    const range = document.createRange();
    range.selectNodeContents(heading);
    const text = range.getBoundingClientRect();
    const block = heading.getBoundingClientRect();
    return { left: text.left - block.left, right: block.right - text.right };
  });
  expect(gaps.left).toBeGreaterThan(gaps.right);
});

test("the rail's language button opens the same picker once the app starts", async ({ app, page }) => {
  await app.ready();
  await expect(page.getByRole("button", { name: "Language: English" })).toBeHidden();
  const button = page.getByRole("button", { name: "Language", exact: true });
  await button.click();
  await expect(page.getByRole("combobox", { name: "Search languages" })).toBeFocused();
  await expect(page.getByRole("option", { name: "English" })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox", { name: "Languages" })).toBeHidden();
  await expect(button).toBeFocused();
});
