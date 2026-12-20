import { join } from "node:path";
import type { Task } from "../jobs.ts";
import { compiled, root } from "../paths.ts";

/** The command that converts `job.source` into `job.voice` and writes the result to `out`. */
export function convertLaunch(job: { source: string; voice: string }, out: string): Task {
  const self = compiled ? [process.execPath] : [process.execPath, join(root, "src", "main.ts")];
  let device: string | null = null;
  let steps = 0;
  let done = 0;
  return {
    launch: { argv: [...self, "--convert", job.source, job.voice, out] },
    watch: {
      read(line) {
        const on = /^device (.+)$/.exec(line);
        if (on) device = on[1] === "CPU" ? "CPU" : `GPU · ${on[1]}`;
        const share = /^progress ([\d.]+) (\d+)$/.exec(line);
        if (share) {
          steps = Number(share[2]);
          done = Number(share[1]) * steps;
        }
        return Boolean(on || share);
      },
      progress: () => ({ device, steps, done, now: null }),
      marks: () => [],
    },
  };
}
