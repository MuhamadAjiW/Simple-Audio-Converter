import type { Settings } from "./settings.ts";

/** What the page asks for. Each sound is a path to a WAV file the server wrote. */
export type Job =
  | { kind: "speak"; text: string; voice: string | null; settings: Settings }
  | { kind: "convert"; source: string; voice: string }
  | { kind: "clean"; source: string };

/** A process that does one job and writes its result as a WAV file, then exits. */
export type Launch = { argv: string[]; env?: Record<string, string>; fallback?: Launch };

/** What a running job has done, as the page shows it. */
export type Progress = {
  /** Where the job runs, such as "Apple M5 Pro · Metal", "GPU · DirectML" or "CPU", once known. */
  device: string | null;
  /** The job's parts or pieces, and how many are done, which may be a fraction. */
  steps: number;
  done: number;
  /** The text being spoken. */
  now: string | null;
};

/** Follows a job through its process's error output. */
export type Watch = {
  /** Reads one line, and says whether it was progress, which a failure's message leaves out. */
  read(line: string): boolean;
  progress(): Progress;
  /** Where each spoken part starts in the result, in seconds. */
  marks(): number[];
};

export type Task = { launch: Launch; watch: Watch };
