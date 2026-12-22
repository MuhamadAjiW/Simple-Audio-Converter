import type { Page } from "@playwright/test";
import { expect, test } from "../support/app.ts";
import { text, tone, type Upload, zipOf } from "../support/files.ts";

async function choose(page: Page, button: string, files: Upload[]) {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: button }).click();
  await (await chooser).setFiles(files);
}

test("several recordings and a zip of them make one list, files with no sound are skipped, and one left shows its player", async ({
  app,
  page,
}) => {
  await app.ready();
  await page.getByRole("button", { name: "Clean" }).click();
  const zip = zipOf("interviews.zip", [tone("anna.wav", 1.5), text("notes.txt", "not a recording")]);
  await choose(page, "Choose files", [tone("intro.wav", 1), zip]);

  await expect(page.getByRole("alert")).toContainText("notes.txt has no sound this app can read.");
  await expect(page.getByText("Recordings or videos")).toBeVisible();
  await expect(page.getByText("2 files · 0:02")).toBeVisible();
  await expect(page.getByText("interviews.zip")).toBeVisible();
  await expect(page.getByRole("button", { name: "Clean 2" })).toBeEnabled();

  await page.getByRole("button", { name: "Remove intro.wav" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Remove", exact: true })).toBeFocused();
  await expect(page.getByRole("button", { name: "Clean", exact: true }).last()).toBeEnabled();
  await expect(page.getByRole("slider", { name: "Position in anna.wav" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Record", exact: true })).toBeVisible();

  await choose(page, "Add files", [
    text("notes.txt", "not a recording"),
    { ...text("broken.zip", "not a zip"), mimeType: "application/zip" },
  ]);
  await expect(page.getByRole("alert")).toContainText("broken.zip is not a zip file. notes.txt has no sound this app can read.");
  await expect(page.getByRole("button", { name: "Add files" })).toHaveCount(1);

  await choose(page, "Add files", [tone("outro.wav", 1)]);
  await expect(page.getByRole("button", { name: "Clean 2" })).toBeEnabled();
});

test("a batch carries on past a file that fails, and the failed file can be tried again", async ({ app, page }) => {
  await app.ready();
  await page.getByRole("button", { name: "Clean" }).click();
  await choose(page, "Choose files", [tone("first.wav", 1), tone("second.wav", 1)]);
  await page.getByRole("button", { name: "Clean 2" }).click();

  // The models are fakes, so every file fails, and the batch still reaches the last one.
  await expect(page.getByText("Cleaned 0 of 2")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Try first.wav again" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Try second.wav again" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Download all" })).toBeDisabled();
  await expect(page.getByText("Speech and background of")).toHaveCount(0);

  const sent = page.waitForRequest((request) => request.url().endsWith("/api/clean"));
  await page.getByRole("button", { name: "Try second.wav again" }).click();
  await sent;
  await expect(page.getByRole("button", { name: "Try second.wav again" })).toBeEnabled({ timeout: 60_000 });
  await expect(page.getByText("Cleaned 0 of 2")).toBeVisible();
  await expect(page.getByRole("button", { name: "Clean 2" })).toBeEnabled();
});

test("text files and a zip of them join what was typed as Speak's list, one file per text", async ({ app, page }) => {
  await app.ready();
  await page.getByPlaceholder("Type or paste text").fill("Typed first.");
  const zip = zipOf("book.zip", [text("chapter-02.md", "Two.\n\nStill two."), text("cover.jpg", "")]);
  await choose(page, "Add text files", [text("chapter-01.txt", "One."), zip]);

  await expect(page.getByRole("alert")).toContainText("cover.jpg has no text this app can read.");
  await expect(page.getByText("3 texts · 4 paragraphs")).toBeVisible();
  await expect(page.locator(".texts .row .what > span")).toHaveText(["Typed text", "chapter-01.txt", "chapter-02.md"]);
  await expect(page.getByRole("button", { name: "Speak 3" })).toBeVisible();

  await page.getByRole("button", { name: "Type another" }).click();
  await page.getByPlaceholder("Type or paste text").fill("Typed last.");
  await expect(page.getByRole("button", { name: "Speak 4" })).toBeVisible();
  await choose(page, "Add text files", [text("chapter-03.txt", "Three.")]);
  await expect(page.getByText("5 texts · 6 paragraphs")).toBeVisible();
  await expect(page.locator(".texts .row .what > span")).toHaveText([
    "Typed text",
    "chapter-01.txt",
    "chapter-02.md",
    "Typed text 2",
    "chapter-03.txt",
  ]);

  await page.getByRole("button", { name: "Type another" }).click();
  await page.getByPlaceholder("Type or paste text").fill("Typed again.");
  await page.getByRole("button", { name: "Add to list" }).click();
  await expect(page.getByText("6 texts · 7 paragraphs")).toBeVisible();

  for (const name of ["Typed text", "chapter-01.txt", "chapter-02.md", "Typed text 2", "chapter-03.txt", "Typed text 3"]) {
    await page.getByRole("button", { name: `Remove ${name}`, exact: true }).click();
  }
  await expect(page.getByPlaceholder("Type or paste text")).toBeVisible();
  await expect(page.getByRole("button", { name: "Speak", exact: true }).last()).toBeVisible();
});
