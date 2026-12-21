import { availableParallelism } from "node:os";
import { join } from "node:path";
import { modelsDir, voxcpmDir } from "../desktop/paths.ts";
import { type Pcm, readWav, writeWav } from "../shared/audio.ts";
import { paragraphsOf } from "../shared/text.ts";
import type { Job, Task, Watch } from "./jobs.ts";

/** The voice encoder's rate. The runtime would resample linearly, which aliases. */
const VOICE_RATE = 16000;
const VOICE_SECONDS = 10;

/** Writes the voice and the text where the command reads them, and returns the command. */
export async function speakLaunch(job: Omit<Job & { kind: "speak" }, "kind">, out: string, tmp: string): Promise<Task> {
  const { settings } = job;
  const paragraphs = paragraphsOf(job.text);
  if (paragraphs.length === 0) throw new Error("No text to read");
  if (settings.voice === "sample" && !job.voice) throw new Error("No voice sample");

  const textPath = join(tmp, "text.txt");
  // The command reads one part per line, and an empty line as a pause between paragraphs.
  const style = settings.description ? `(${settings.description}) ` : "";
  await Bun.write(textPath, `${paragraphs.map((parts) => parts.map((part) => style + part).join("\n")).join("\n\n")}\n`);

  const voiceArgs: string[] = [];
  if (settings.voice === "sample" && job.voice) {
    const voice = readWav(new Uint8Array(await Bun.file(job.voice).arrayBuffer()));
    const head = { rate: voice.rate, samples: voice.samples.subarray(0, VOICE_SECONDS * voice.rate) };
    const voicePath = join(tmp, "voice.wav");
    await Bun.write(voicePath, writeWav({ rate: VOICE_RATE, samples: resample(head, VOICE_RATE) }));
    voiceArgs.push("-r", voicePath);
  }

  const argv = [
    join(voxcpmDir, process.platform === "win32" ? "voxcpm2-cli.exe" : "voxcpm2-cli"),
    "--text-file",
    textPath,
    ...voiceArgs,
    "-o",
    out,
    "--cfg",
    String(settings.guidance),
    "--timesteps",
    String(settings.steps),
    "--seed",
    String(settings.seed),
    "--pause",
    String(settings.pause),
    "--threads",
    String(Math.max(1, Math.floor(availableParallelism() / 2))),
    join(modelsDir, "voxcpm2", "base.gguf"),
    join(modelsDir, "voxcpm2", "acoustic.gguf"),
  ];
  const watch = speakWatch(paragraphs, settings.pause);
  if (settings.device === "cpu") return { launch: { argv: [...argv, "--cpu"] }, watch };
  if (settings.device === "gpu") return { launch: { argv: [...argv, "--no-cpu-retry"] }, watch };
  // The command retries a failed GPU run itself; this covers a driver that kills the process.
  return { launch: { argv, fallback: { argv: [...argv, "--cpu"] } }, watch };
}

const apis: Record<string, string> = { MTL: "Metal", Vulkan: "Vulkan", CUDA: "CUDA" };

/** Follows the command's log: the device it loads, then one line per part with the part's length. */
function speakWatch(paragraphs: string[][], pause: number): Watch {
  const parts = paragraphs.flat();
  // The parts that open a paragraph after the first, which the command delays by a pause.
  const opens = new Set<number>();
  let first = 0;
  for (const paragraph of paragraphs) {
    if (first > 0) opens.add(first);
    first += paragraph.length;
  }
  let device: string | null = null;
  let lengths: number[] = [];
  return {
    read(line) {
      const backend = /^\s*Backend:\s+(GPU|CPU)/.exec(line);
      // A GPU run that failed starts again on the CPU, from the first part.
      if (backend) {
        lengths = [];
        device = backend[1] === "CPU" ? "CPU" : null;
        return false;
      }
      const gpu = /using device (\S+) \((.+?)\)(?= \(| -|$)/.exec(line);
      if (gpu) {
        const id = gpu[1]!.replace(/\d+$/, "");
        device = `${gpu[2]} · ${apis[id] ?? id}`;
        return false;
      }
      const part = /^Part: .*?([\d.]+)s\s*$/.exec(line);
      if (!part) return false;
      lengths.push(Number(part[1]));
      device ??= "CPU";
      return true;
    },
    progress: () => ({ device, steps: parts.length, done: lengths.length, now: parts[lengths.length] ?? null }),
    marks() {
      let at = 0;
      return lengths.map((length, index) => {
        if (opens.has(index)) at += pause;
        const start = at;
        at += length;
        return start;
      });
    },
  };
}

/** Windowed-sinc resampling, low-passed below the lower of the two Nyquist frequencies. */
function resample({ rate, samples }: Pcm, to: number): Float32Array {
  if (rate === to) return samples.slice();
  const ratio = to / rate;
  const cutoff = Math.min(1, ratio);
  const zeros = 16;
  const reach = zeros / cutoff;
  const out = new Float32Array(Math.floor(samples.length * ratio));
  for (let i = 0; i < out.length; i++) {
    const center = i / ratio;
    const last = Math.min(samples.length - 1, Math.floor(center + reach));
    let sum = 0;
    let weights = 0;
    for (let j = Math.max(0, Math.ceil(center - reach)); j <= last; j++) {
      const x = (j - center) * cutoff;
      const weight = sinc(x) * (0.5 + 0.5 * Math.cos((Math.PI * x) / zeros));
      sum += weight * samples[j]!;
      weights += weight;
    }
    out[i] = weights === 0 ? 0 : sum / weights;
  }
  return out;
}

function sinc(x: number): number {
  return x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
}
