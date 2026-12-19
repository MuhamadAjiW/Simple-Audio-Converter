import { join } from "node:path";
import type { Launch } from "../jobs.ts";
import { compiled, root } from "../paths.ts";

/** The command that converts `job.source` into `job.voice` and writes the result to `out`. */
export function convertLaunch(job: { source: string; voice: string }, out: string): Launch {
  const self = compiled ? [process.execPath] : [process.execPath, join(root, "src", "main.ts")];
  return { argv: [...self, "--convert", job.source, job.voice, out] };
}
