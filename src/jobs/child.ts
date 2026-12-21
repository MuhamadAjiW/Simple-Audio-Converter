import { join } from "node:path";
import { compiled, root } from "../desktop/paths.ts";
import type { Task } from "./jobs.ts";

/** Runs this executable again as an ONNX worker, which reports its device and progress on stderr. */
export function childTask(flag: "--convert" | "--clean", args: string[]): Task {
  const self = compiled ? [process.execPath] : [process.execPath, join(root, "src", "main.ts")];
  let device: string | null = null;
  let steps = 0;
  let done = 0;
  return {
    launch: { argv: [...self, flag, ...args] },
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
