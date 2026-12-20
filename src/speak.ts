import { availableParallelism } from "node:os";
import { join } from "node:path";
import { type Pcm, readWav, writeWav } from "./audio.ts";
import type { Launch } from "./jobs.ts";
import { modelsDir, voxcpmDir } from "./paths.ts";

/** The voice encoder's rate. The runtime would resample linearly, which aliases. */
const VOICE_RATE = 16000;
const VOICE_SECONDS = 10;
/** A decode step makes 0.16 s and a part stops at 200 steps, 32 s; 200 Indonesian characters took 69 steps, 11 s. */
const PART_CHARS = 200;

/** Writes the voice and the text where the command reads them, and returns the command. */
export async function speakLaunch(job: { text: string; voice: string }, out: string, tmp: string): Promise<Launch> {
  const paragraphs = job.text
    .split(/\r\n|[\n\r\u2028\u2029]/)
    .map((line) => split(line, PART_CHARS))
    .filter((parts) => parts.length > 0);
  if (paragraphs.length === 0) throw new Error("No text to read");

  const voice = readWav(new Uint8Array(await Bun.file(job.voice).arrayBuffer()));
  const head = { rate: voice.rate, samples: voice.samples.subarray(0, VOICE_SECONDS * voice.rate) };
  const voicePath = join(tmp, "voice.wav");
  const textPath = join(tmp, "text.txt");
  await Bun.write(voicePath, writeWav({ rate: VOICE_RATE, samples: resample(head, VOICE_RATE) }));
  // The command reads one part per line, and an empty line as a pause between paragraphs.
  await Bun.write(textPath, `${paragraphs.map((parts) => parts.join("\n")).join("\n\n")}\n`);

  const argv = [
    join(voxcpmDir, process.platform === "win32" ? "voxcpm2-cli.exe" : "voxcpm2-cli"),
    "--text-file",
    textPath,
    "-r",
    voicePath,
    "-o",
    out,
    "--threads",
    String(Math.max(1, Math.floor(availableParallelism() / 2))),
    join(modelsDir, "voxcpm2", "base.gguf"),
    join(modelsDir, "voxcpm2", "acoustic.gguf"),
  ];
  // The command retries a failed GPU run itself; this covers a driver that kills the process.
  return { argv, fallback: { argv: [...argv, "--cpu"] } };
}

// Each keeps its separator in one capture group, so the pieces join back into the line.
const separators = [/([.!?…]+["'”’)\]]*\s+|[。！？]+\s*)/u, /([,;:]\s+|[，、；：]\s*)/u, /(\s+)/u];

/** Cuts a line at sentence ends, then commas, then spaces, then anywhere, packing pieces up to `limit` characters. */
function split(text: string, limit: number, level = 0): string[] {
  if (text.trim().length <= limit) return text.trim() ? [text.trim()] : [];
  const separator = separators[level];
  const pieces = separator ? cut(text, separator) : chunks(text, limit);
  const parts: string[] = [];
  let current = "";
  for (const piece of pieces) {
    if ((current + piece).trim().length <= limit) {
      current += piece;
      continue;
    }
    if (current.trim()) parts.push(current.trim());
    current = "";
    if (piece.trim().length <= limit) current = piece;
    else parts.push(...split(piece, limit, level + 1));
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function cut(text: string, separator: RegExp): string[] {
  const raw = text.split(separator);
  const pieces: string[] = [];
  for (let i = 0; i < raw.length; i += 2) pieces.push(raw[i]! + (raw[i + 1] ?? ""));
  return pieces;
}

function chunks(text: string, size: number): string[] {
  const chars = Array.from(text);
  const pieces: string[] = [];
  for (let i = 0; i < chars.length; i += size) pieces.push(chars.slice(i, i + size).join(""));
  return pieces;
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
