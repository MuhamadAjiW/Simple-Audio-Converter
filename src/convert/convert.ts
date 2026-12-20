import { join } from "node:path";
import type { Pcm } from "../audio.ts";
import { modelsDir } from "../paths.ts";
import { resample } from "./dsp.ts";
import { speakerFbank, tokenizerMel, voiceMel } from "./features.ts";
import { backends, InferenceSession, Tensor } from "./ort.ts";

export const RATE = 24000;
const HEARD_RATE = 16000;
// A longer sample copied some voices worse.
const VOICE_SECONDS = 10;
// The span of one speech token, so a piece cut on it keeps its length in tokens.
const UNIT = (HEARD_RATE * 40) / 1000;
// Memory grows with the tokens of one piece.
const PIECE = HEARD_RATE * 20;

export type Device = "dml" | "cpu";

/** DirectML then the CPU on Windows, the CPU elsewhere. */
export function defaultDevices(): Device[] {
  return process.platform === "win32" ? ["dml", "cpu"] : ["cpu"];
}

const deviceOptions: Record<Device, InferenceSession.SessionOptions> = {
  // DirectML cannot run with memory patterns or parallel execution.
  dml: { executionProviders: ["dml"], enableMemPattern: false, executionMode: "sequential" },
  cpu: { executionProviders: ["cpu"] },
};

/** What a conversion tells whoever runs it: the device each model opens on, and the share done of how many pieces. */
export type Report = { device(device: Device): void; progress(share: number, pieces: number): void };

// A device that cannot open a session cannot open the next model's either.
const unusable = new Set<Device>();

async function withModel<T>(
  name: string,
  devices: Device[],
  report: Report,
  use: (session: InferenceSession) => Promise<T>,
): Promise<T> {
  const available = backends();
  const path = join(modelsDir, "cosyvoice", `${name}.onnx`);
  let failure: unknown = new Error(`No execution provider for ${name}`);
  const candidates = devices.filter((d) => available.includes(d) && !unusable.has(d));
  // The worker's last stderr line is its error, so only a failure with a fallback is noted.
  const note = (device: Device, error: unknown) => {
    if (device !== candidates.at(-1)) console.error(`${name} leaves ${device}: ${String(error).split("\n")[0]}`);
  };
  for (const device of candidates) {
    let session: InferenceSession;
    try {
      session = await InferenceSession.create(path, deviceOptions[device]);
    } catch (error) {
      unusable.add(device);
      note(device, error);
      failure = error;
      continue;
    }
    report.device(device);
    try {
      return await use(session);
    } catch (error) {
      note(device, error);
      failure = error;
    } finally {
      await session.release();
    }
  }
  throw failure;
}

/** The first seconds of the voice, raised so its peak is at least half of full scale. */
function voiceSample({ rate, samples }: Pcm): Float32Array {
  const voice = samples.slice(0, VOICE_SECONDS * rate);
  let peak = 0;
  for (const value of voice) peak = Math.max(peak, Math.abs(value));
  const gain = Math.max(1, 0.5 / Math.max(peak, 0.001));
  return voice.map((value) => value * gain);
}

/** 20 seconds at a time, each cut in the quietest half second of its last 5. */
function pieces(samples: Float32Array): Float32Array[] {
  const out: Float32Array[] = [];
  let rest = samples;
  while (rest.length > PIECE) {
    const tailStart = PIECE - 5 * HEARD_RATE;
    const levels: number[] = [];
    for (let unit = 0; unit < (5 * HEARD_RATE) / UNIT; unit++) {
      let sum = 0;
      for (let i = 0; i < UNIT; i++) sum += (rest[tailStart + unit * UNIT + i] as number) ** 2;
      levels.push(Math.sqrt(sum / UNIT));
    }
    let best = 0;
    let bestLevel = Number.POSITIVE_INFINITY;
    for (let start = 0; start + 13 <= levels.length; start++) {
      let level = 0;
      for (let i = start; i < start + 13; i++) level += levels[i] as number;
      if (level < bestLevel) [best, bestLevel] = [start, level];
    }
    const cut = tailStart + (best + 6) * UNIT;
    out.push(rest.subarray(0, cut));
    rest = rest.subarray(cut);
  }
  if (rest.length) out.push(rest);
  return out;
}

async function tokenize(session: InferenceSession, samples: Float32Array): Promise<Int32Array> {
  const mel = tokenizerMel(samples);
  const feats = new Float32Array(mel.data.length);
  for (let frame = 0; frame < mel.count; frame++) {
    for (let band = 0; band < mel.width; band++) {
      feats[band * mel.count + frame] = mel.data[frame * mel.width + band] as number;
    }
  }
  const result = await session.run({
    feats: new Tensor("float32", feats, [1, mel.width, mel.count]),
    feats_length: new Tensor("int32", Int32Array.of(mel.count), [1]),
  });
  return result.indices?.data as Int32Array;
}

/** Says the source again in the voice, keeping the source's words and timing. Returns 24 kHz audio. */
export async function convert(
  source: Pcm,
  voice: Pcm,
  report: Report,
  devices = defaultDevices(),
): Promise<Float32Array> {
  const sample = voiceSample(voice);
  const voiceHeard = resample(sample, voice.rate, HEARD_RATE);
  const voiceFull = resample(sample, voice.rate, RATE);
  const sourcePieces = pieces(resample(source.samples, source.rate, HEARD_RATE));
  const n = sourcePieces.length;
  // Each piece passes three models and the voice two; a step's number holds when a model retries on the CPU.
  const reached = (step: number) => report.progress(step / (3 * n + 2), n);

  // Each model is freed before the next loads, so only the largest is ever in memory.
  const [voiceTokens, sourceTokens] = await withModel("speech_tokenizer_v3", devices, report, async (session) => {
    const voiceTokens = await tokenize(session, voiceHeard);
    reached(1);
    const sourceTokens: Int32Array[] = [];
    for (const piece of sourcePieces) {
      sourceTokens.push(await tokenize(session, piece));
      reached(1 + sourceTokens.length);
    }
    return [voiceTokens, sourceTokens] as const;
  });
  if (sourceTokens.some((tokens) => tokens.length === 0)) throw new Error("The source recording is too short");

  const embedding = await withModel("campplus", devices, report, async (session) => {
    const fbank = speakerFbank(voiceHeard);
    const result = await session.run({ input: new Tensor("float32", fbank.data, [1, fbank.count, fbank.width]) });
    reached(n + 2);
    return result.output?.data as Float32Array;
  });

  const mel = voiceMel(voiceFull);
  // The flow expects two mel frames for each prompt token.
  const count = Math.min(voiceTokens.length, Math.floor(mel.count / 2));
  if (count === 0) throw new Error("The voice recording is too short");
  const promptToken = new Tensor("int32", voiceTokens.slice(0, count), [1, count]);
  const promptFeat = new Tensor("float32", mel.data.slice(0, count * 2 * mel.width), [1, count * 2, mel.width]);
  const speaker = new Tensor("float32", embedding, [1, embedding.length]);

  const mels = await withModel("flow", devices, report, async (session) => {
    const mels: Tensor[] = [];
    for (const tokens of sourceTokens) {
      const result = await session.run({
        token: new Tensor("int64", BigInt64Array.from(tokens, BigInt), [1, tokens.length]),
        prompt_token: promptToken,
        prompt_feat: promptFeat,
        embedding: speaker,
      });
      if (!result.tts_mel) throw new Error("The flow model returned no mel");
      mels.push(result.tts_mel);
      reached(n + 2 + mels.length);
    }
    return mels;
  });

  const speech = await withModel("hift", devices, report, async (session) => {
    const parts: Float32Array[] = [];
    for (const speechFeat of mels) {
      const result = await session.run({ speech_feat: speechFeat });
      parts.push(result.generated_speech?.data as Float32Array);
      reached(2 * n + 2 + parts.length);
    }
    return parts;
  });

  const out = new Float32Array(speech.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of speech) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
