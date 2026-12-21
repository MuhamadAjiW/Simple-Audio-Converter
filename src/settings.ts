/** How Speak reads text, as the settings sheet edits it and the server passes it to VoxCPM2. */
export type Settings = {
  /** Copy the voice sample, or make a voice from the description alone. */
  voice: "sample" | "description";
  /** How the voice speaks, given to the model in parentheses before each part and not read aloud. */
  description: string;
  /** VoxCPM2's classifier-free guidance. */
  guidance: number;
  /** VoxCPM2's flow-matching steps per frame. */
  steps: number;
  seed: number;
  /** Seconds of silence between paragraphs. */
  pause: number;
  device: "auto" | "gpu" | "cpu";
};

export const ranges = {
  guidance: { min: 1, max: 4, step: 0.1 },
  steps: { min: 4, max: 30, step: 1 },
  pause: { min: 0, max: 2, step: 0.1 },
} as const;

export const MAX_SEED = 2147483647;

export const defaults: Settings = {
  voice: "sample",
  description: "",
  guidance: 2,
  steps: 10,
  seed: 42,
  pause: 0.4,
  device: "auto",
};

/** Settings from untrusted JSON: each field that is missing or out of range takes its default. */
export function parseSettings(value: unknown): Settings {
  const input = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  const number = (key: keyof typeof ranges) => {
    const given = input[key];
    const { min, max } = ranges[key];
    return typeof given === "number" && given >= min && given <= max ? given : defaults[key];
  };
  // A line break would split the text file the command reads, and a parenthesis would end the description early.
  const description =
    typeof input.description === "string"
      ? input.description
          .replace(/[\s()]+/g, " ")
          .trim()
          .slice(0, 200)
      : "";
  const seed = input.seed;
  return {
    voice: input.voice === "description" ? "description" : "sample",
    description,
    guidance: number("guidance"),
    steps: Number.isInteger(input.steps) ? number("steps") : defaults.steps,
    seed: Number.isInteger(seed) && (seed as number) >= 0 && (seed as number) <= MAX_SEED ? (seed as number) : defaults.seed,
    pause: number("pause"),
    device: input.device === "gpu" || input.device === "cpu" ? input.device : "auto",
  };
}
