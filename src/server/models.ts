import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, open, rename, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { compiled, modelsDir } from "../desktop/paths.ts";
import pinned from "./models.json";

/** A model file the app needs, pinned to one upload by its address, hash and size. */
export type Model = { path: string; url: string; sha256: string; size: number };

// A run from source can point at a fake model host, for the flows; a built app always uses the pinned models.
const replaced = compiled ? undefined : process.env.SIMPLE_AUDIO_CONVERTER_MODELS;

export const models: Model[] = replaced ? JSON.parse(readFileSync(replaced, "utf8")) : pinned;

/** A download whose hash did not match, so its part was deleted. */
export class Damaged extends Error {}

// A connection that sends nothing for this long counts as lost.
const STALL_MS = 30_000;

const sizeOf = (file: string) =>
  stat(file).then(
    ({ size }) => size,
    () => 0,
  );
const fileOf = (model: Model) => join(modelsDir, model.path);

/** A model is in place once its file has the pinned size. */
export async function placed(model: Model): Promise<boolean> {
  return (await sizeOf(fileOf(model))) === model.size;
}

/** The bytes of a model on disk: all of them once it is in place, or what its part holds. */
export async function have(model: Model): Promise<number> {
  if (await placed(model)) return model.size;
  return Math.min(await sizeOf(`${fileOf(model)}.part`), model.size);
}

/** Downloads a model into place, carrying on from its part, checks its hash, and reports the bytes on disk as they grow. */
export async function fetchModel(model: Model, report: (bytes: number) => void = () => {}) {
  if (await placed(model)) return;
  await download({ ...model, path: fileOf(model), name: model.path }, report);
}

/** Downloads a pinned file to `path`, carrying on from its part, until it is in place or `signal` aborts. */
export async function download(model: Model & { name: string }, report: (bytes: number) => void, signal?: AbortSignal) {
  const file = model.path;
  const part = `${file}.part`;
  const host = new URL(model.url).host;
  const lost = () => signal?.reason ?? new Error(`${host} could not be reached. Check the internet connection.`);
  await mkdir(dirname(file), { recursive: true });
  let bytes = await sizeOf(part);
  if (bytes > model.size) {
    await rm(part);
    bytes = 0;
  }
  let hash = createHash("sha256");
  if (bytes > 0) for await (const chunk of Bun.file(part).stream()) hash.update(chunk);
  report(bytes);
  if (bytes < model.size) {
    const controller = new AbortController();
    const stall = setTimeout(() => controller.abort(), STALL_MS);
    try {
      const headers: Record<string, string> = bytes > 0 ? { range: `bytes=${bytes}-` } : {};
      const both = signal ? AbortSignal.any([controller.signal, signal]) : controller.signal;
      const response = await fetch(model.url, { headers, signal: both }).catch(() => {
        throw lost();
      });
      if (!response.ok || !response.body) throw new Error(`${host} answered ${response.status}.`);
      // A server that ignores the range sends the whole file again.
      const whole = response.status !== 206;
      if (whole) {
        bytes = 0;
        hash = createHash("sha256");
      }
      const reader = response.body.getReader();
      const handle = await open(part, whole ? "w" : "a");
      try {
        for (;;) {
          const { done, value } = await reader.read().catch(() => {
            throw lost();
          });
          if (done) break;
          stall.refresh();
          hash.update(value);
          await handle.write(value);
          bytes += value.byteLength;
          report(bytes);
        }
      } finally {
        await handle.close();
      }
    } finally {
      clearTimeout(stall);
    }
    if (bytes < model.size) throw lost();
  }
  const digest = hash.digest("hex");
  if (digest !== model.sha256) {
    await rm(part);
    throw new Damaged(`${model.name} arrived damaged and was deleted. Retry downloads it again.`);
  }
  await rename(part, file);
}
