/** What the page asks for. Each sound is a path to a WAV file the server wrote. */
export type Job =
  | { kind: "speak"; text: string; voice: string }
  | { kind: "convert"; source: string; voice: string };

/** A process that does one job and writes its result as a WAV file, then exits. */
export type Launch = { argv: string[]; env?: Record<string, string>; fallback?: Launch };
