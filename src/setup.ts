import { Damaged, fetchModel, have, models, placed } from "./models.ts";

/** One model file, as the setup screen counts it. */
export type Have = { path: string; size: number; have: number };

/** Where the first-run download stands, as the page polls it. */
export type Setup =
  | { kind: "idle"; files: Have[] }
  | { kind: "downloading"; files: Have[]; path: string; already: number; speed: number }
  | { kind: "failed"; files: Have[]; path: string; message: string; kept: boolean }
  | { kind: "done" };

type Run =
  | { kind: "idle" }
  | { kind: "downloading"; path: string; have: number; already: number; since: number }
  | { kind: "failed"; path: string; message: string; kept: boolean };

let run: Run = { kind: "idle" };
let task: Promise<void> | null = null;

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

export async function setup(): Promise<Setup> {
  if (run.kind !== "downloading" && (await Promise.all(models.map(placed))).every(Boolean)) return { kind: "done" };
  const current = run;
  const files = await Promise.all(
    models.map(async (model) => ({
      path: model.path,
      size: model.size,
      have: current.kind === "downloading" && current.path === model.path ? current.have : await have(model),
    })),
  );
  switch (current.kind) {
    case "idle":
      return { kind: "idle", files };
    case "failed":
      return { ...current, files };
    case "downloading": {
      const seconds = (performance.now() - current.since) / 1000;
      const received = Math.max(0, sum(files.map((file) => file.have)) - current.already);
      return { kind: "downloading", files, path: current.path, already: current.already, speed: received / seconds };
    }
  }
}

/** Starts downloading the missing models one at a time, unless a download already runs. */
export function start() {
  if (task) return;
  run = { kind: "idle" };
  task = download().finally(() => (task = null));
}

async function download() {
  const already = sum(await Promise.all(models.map(have)));
  const since = performance.now();
  for (const model of models) {
    if (await placed(model)) continue;
    const current = { kind: "downloading" as const, path: model.path, have: await have(model), already, since };
    run = current;
    try {
      await fetchModel(model, (bytes) => (current.have = bytes));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      run = { kind: "failed", path: model.path, message, kept: !(error instanceof Damaged) };
      return;
    }
  }
  run = { kind: "idle" };
}
