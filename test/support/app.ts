import { type ChildProcess, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test as base, expect, type Page } from "@playwright/test";
import { type Host, startHost } from "./host.ts";

/** A model the fake host serves, with the bytes it should arrive as. */
export type FakeModel = { path: string; bytes: Uint8Array };

/** One file for each page's models, so the setup screen shows all three rows. */
const fakeModels = (): FakeModel[] =>
  ["voxcpm2/base.gguf", "cosyvoice/flow.onnx", "clean/voice_isolator.onnx"].map((path) => ({ path, bytes: randomBytes(64 * 1024) }));

export const modelPath = (model: FakeModel) => `/models/${model.path}`;

/** The app, run from source on a scratch data folder, with every internet server faked. */
export type App = {
  models: FakeModel[];
  data: string;
  /** The address the app's page is served from, once started. */
  url(): string;
  start(): Promise<void>;
  restart(): Promise<void>;
  /** Starts the app, accepts the license and waits for the models to download. */
  ready(): Promise<void>;
  exited(): Promise<number | null>;
};

const repo = join(import.meta.dirname, "..", "..");

function launch(env: Record<string, string>): Promise<{ child: ChildProcess; url: string }> {
  const child = spawn("bun", ["test/support/server.ts"], {
    cwd: repo,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "inherit"],
  });
  return new Promise((resolve, reject) => {
    child.once("exit", (code) => reject(new Error(`The server exited with ${code} before it was ready`)));
    createInterface({ input: child.stdout! }).once("line", (url) => resolve({ child, url }));
  });
}

async function stopped(child: ChildProcess): Promise<number | null> {
  if (child.exitCode !== null) return child.exitCode;
  return new Promise((resolve) => child.once("exit", resolve));
}

export const test = base.extend<{ host: Host; app: App }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's dependencies from this pattern.
  host: async ({}, use) => {
    const host = await startHost();
    host.answer("/releases", { body: "[]", type: "application/json" });
    await use(host);
    await host.close();
  },
  app: async ({ host, page }, use) => {
    const scratch = await mkdtemp(join(tmpdir(), "simple-audio-converter-flow-"));
    const data = join(scratch, "data");
    const models = fakeModels();
    for (const model of models) host.answer(modelPath(model), { body: model.bytes });
    let child: ChildProcess | null = null;
    let url = "";
    const start = async () => {
      const pinned = models.map((model) => ({
        path: model.path,
        url: host.url + modelPath(model),
        sha256: createHash("sha256").update(model.bytes).digest("hex"),
        size: model.bytes.length,
      }));
      await writeFile(join(scratch, "models.json"), JSON.stringify(pinned));
      const launched = await launch({
        SIMPLE_AUDIO_CONVERTER_DATA: data,
        SIMPLE_AUDIO_CONVERTER_MODELS: join(scratch, "models.json"),
        SIMPLE_AUDIO_CONVERTER_RELEASES: `${host.url}/releases`,
      });
      child = launched.child;
      url = launched.url;
      await page.goto(url);
    };
    const stop = async () => {
      if (!child) return;
      child.kill();
      await stopped(child);
    };
    await use({
      models,
      data,
      url: () => url,
      start,
      restart: async () => {
        await stop();
        await start();
      },
      ready: async () => {
        await start();
        await accept(page);
        await expect(page.getByRole("heading", { name: "Speak", exact: true })).toBeVisible();
      },
      exited: () => stopped(child!),
    });
    await stop();
    await rm(scratch, { recursive: true, force: true });
  },
});

/** Resolves once the app has written `size` bytes of a model's download to disk, or after 10 seconds. */
export async function stored(app: App, model: FakeModel, size: number) {
  const part = join(app.data, "models", `${model.path}.part`);
  for (let tries = 0; tries < 500; tries++) {
    if (((await stat(part).catch(() => null))?.size ?? 0) >= size) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

export async function accept(page: Page) {
  await page.getByRole("button", { name: "Accept", exact: true }).click();
}

export type { Host };
export { expect };
