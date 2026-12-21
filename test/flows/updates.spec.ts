import { expect, type Host, test } from "../support/app.ts";

const assets = ["simple-audio-converter.exe", "simple-audio-converter-macos-arm64.zip", "simple-audio-converter-linux-x64.tar.gz"];

function release(version: string, notes: string) {
  return {
    tag_name: `v${version}`,
    prerelease: false,
    published_at: "2026-12-01T00:00:00Z",
    body: notes,
    assets: assets.map((name) => ({
      name,
      size: 120e6,
      digest: `sha256:${"a".repeat(64)}`,
      browser_download_url: `https://example.com/${name}`,
    })),
  };
}

function github(host: Host, releases: unknown[]) {
  host.answer("/releases", { body: JSON.stringify(releases), type: "application/json" });
}

test.beforeEach(async ({ app, page }) => {
  await app.ready();
  await page.getByRole("button", { name: "Help and credits" }).click();
});

test("an app on the newest version says so", async ({ host, page }) => {
  github(host, [release("0.9.0", "## What's new\n- Older")]);
  await page.getByRole("button", { name: "Check for updates" }).click();
  await expect(page.getByText("✓ Latest version")).toBeVisible();
});

test("newer versions are offered with what changed in each", async ({ host, page }) => {
  github(host, [
    release("99.1.0", "## What's new\n- Speak reads **long** text faster\n\n## Fixes\n- Not listed"),
    release("99.2.0", "## What's new\n- Clean keeps the music"),
    { ...release("99.3.0", "## What's new\n- A test build"), prerelease: true },
  ]);
  await page.getByRole("button", { name: "Check for updates" }).click();
  await expect(page.locator(".help .update")).toContainText("Version 99.2.0 is available");

  await page.getByRole("button", { name: "What's new in 2 versions" }).click();
  const news = page.getByRole("dialog", { name: "What's new" });
  await expect(news.getByRole("heading", { name: "99.2.0" })).toBeVisible();
  await expect(news.getByRole("heading", { name: "99.1.0" })).toBeVisible();
  await expect(news.getByRole("listitem")).toHaveText(["Clean keeps the music", "Speak reads long text faster"]);
  await expect(news).toContainText("Version 99.2.0 · 120 MB");

  await news.getByRole("button", { name: "Download" }).click();
  await expect(page.locator(".help .update")).toContainText("Updates install only in the built app.");
});

test("a refusal from GitHub is shown, and Try again checks again", async ({ host, page }) => {
  host.answer("/releases", { status: 403, body: "rate limited" });
  await page.getByRole("button", { name: "Check for updates" }).click();
  await expect(page.locator(".help .update")).toContainText("GitHub answered 403. Try again later.");

  github(host, []);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("✓ Latest version")).toBeVisible();
});

test("a lost connection to GitHub asks to check the internet", async ({ host, page }) => {
  host.answer("/releases", { drop: true });
  await page.getByRole("button", { name: "Check for updates" }).click();
  await expect(page.locator(".help .update")).toContainText("Couldn't reach GitHub. Check the internet connection.");
});

test("an answer from GitHub that isn't a list of releases is shown as unreadable", async ({ host, page }) => {
  host.answer("/releases", { body: JSON.stringify({ message: "Moved" }), type: "application/json" });
  await page.getByRole("button", { name: "Check for updates" }).click();
  await expect(page.locator(".help .update")).toContainText("GitHub sent an answer the app can't read. Try again later.");
});

test("a release with missing fields is skipped, and the others are still offered", async ({ host, page }) => {
  github(host, [{ tag_name: "v99.9.0", prerelease: false }, release("99.1.0", "## What's new\n- Faster")]);
  await page.getByRole("button", { name: "Check for updates" }).click();
  await expect(page.locator(".help .update")).toContainText("Version 99.1.0 is available");
});
