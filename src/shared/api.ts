/** The answers `/api` gives: both servers send them, and the page reads them. */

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

/** One model file, as the setup screen counts it. */
export type Have = { path: string; size: number; have: number };

/** Where the first-run download stands, as the page polls it. */
export type Setup =
  | { kind: "idle"; files: Have[] }
  | { kind: "downloading"; files: Have[]; path: string; already: number; speed: number }
  | { kind: "failed"; files: Have[]; path: string; message: string; kept: boolean }
  | { kind: "done" };

/** Where an update stands, as the help popup shows it. */
export type UpdateState =
  | { phase: "idle" }
  | { phase: "checking" }
  | { phase: "latest" }
  | { phase: "available"; version: string; size: number }
  | { phase: "downloading"; version: string; size: number; received: number }
  | { phase: "ready"; version: string }
  | { phase: "failed"; message: string };

/** A release newer than this app, with its notes as written on GitHub. */
export type Change = { version: string; date: string; notes: string };

/** What `/api/update` answers. Android installs through its own prompt, so it answers `install: "android"`. */
export type UpdateInfo = { current: string; install: "restart" | "android"; state: UpdateState; changes: Change[] };

/** What `/api/terms` answers. */
export type Terms = { accepted: boolean; license: string; notice: string };
