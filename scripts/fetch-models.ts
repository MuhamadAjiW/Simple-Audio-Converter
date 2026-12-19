import { createHash } from "node:crypto";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { modelsDir } from "../src/paths.ts";
import models from "./models.json";

type Model = { path: string; url: string; sha256: string; size: number };

/** Downloads each pinned model missing from models/, or sized wrong, and checks its hash. */
async function fetchModel({ path, url, sha256, size }: Model) {
  const target = join(modelsDir, path);
  if ((await stat(target).catch(() => undefined))?.size === size) return;
  await mkdir(dirname(target), { recursive: true });
  const part = `${target}.part`;
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`${url} answered ${response.status}`);
  const hash = createHash("sha256");
  const writer = Bun.file(part).writer();
  let received = 0;
  for await (const chunk of response.body) {
    hash.update(chunk);
    writer.write(chunk);
    received += chunk.byteLength;
    process.stdout.write(`\r${path} ${Math.floor((received / size) * 100)}%`);
  }
  await writer.end();
  process.stdout.write("\n");
  const digest = hash.digest("hex");
  if (digest !== sha256) {
    await rm(part);
    throw new Error(`${path} has sha256 ${digest}, expected ${sha256}`);
  }
  await rename(part, target);
}

for (const model of models as Model[]) await fetchModel(model);
