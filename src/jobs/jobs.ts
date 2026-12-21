import type { Progress } from "../shared/api.ts";
import type { Settings } from "../shared/settings.ts";

/** What the page asks for. Each sound is a path to a WAV file the server wrote. */
export type Job =
  | { kind: "speak"; text: string; voice: string | null; settings: Settings }
  | { kind: "convert"; source: string; voice: string }
  | { kind: "clean"; source: string };

/** A process that does one job and writes its result as a WAV file, then exits. */
export type Launch = { argv: string[]; env?: Record<string, string>; fallback?: Launch };

/** Follows a job through its process's error output. */
export type Watch = {
  /** Reads one line, and says whether it was progress, which a failure's message leaves out. */
  read(line: string): boolean;
  progress(): Progress;
  /** Where each spoken part starts in the result, in seconds. */
  marks(): number[];
};

export type Task = { launch: Launch; watch: Watch };
