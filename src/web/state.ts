import type { Terms } from "../shared/api.ts";
import { defaults, type Settings } from "../shared/settings.ts";
import type { Job } from "./job.ts";

type State = {
  /** Speak's settings, as the sheet shows them and the server last saved them. */
  settings: Settings;
  jobs: Job[];
  terms: Terms;
};

// One object, because a module cannot reassign a `let` it imports; `terms` is set at start, before anything reads it.
export const state = { settings: { ...defaults }, jobs: [] as Job[] } as State;
