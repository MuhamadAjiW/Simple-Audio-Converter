import { join } from "node:path";
import { modelsDir } from "../../desktop/paths.ts";
import type { Pcm } from "../../shared/audio.ts";
import { resample } from "../convert/dsp.ts";
import { type Device, defaultDevices, type Report, Tensor, withModel } from "../convert/ort.ts";

const RATE = 48000;
const N_FFT = 2048;
const HOP = 480;
const BINS = N_FFT / 2 + 1;
// 8 s windows peaked at 8.8 GB of memory on the CPU; 4 s windows peaked at 3.4 GB at the same speed.
const WINDOW = 4 * RATE;
const OVERLAP = 1 * RATE;

/** A radix-2 FFT in place, forward with sign -1 and inverse unscaled with sign +1. */
class Fft {
  private readonly rev = new Uint32Array(N_FFT);
  private readonly cos = new Float64Array(N_FFT / 2);
  private readonly sin = new Float64Array(N_FFT / 2);
  constructor() {
    const bits = Math.log2(N_FFT);
    for (let i = 0; i < N_FFT; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.rev[i] = r;
    }
    for (let i = 0; i < N_FFT / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / N_FFT);
      this.sin[i] = Math.sin((2 * Math.PI * i) / N_FFT);
    }
  }
  run(re: Float64Array, im: Float64Array, sign: number) {
    const { rev, cos, sin } = this;
    for (let i = 0; i < N_FFT; i++) {
      const j = rev[i]!;
      if (j > i) {
        [re[i], re[j]] = [re[j]!, re[i]!];
        [im[i], im[j]] = [im[j]!, im[i]!];
      }
    }
    for (let size = 2; size <= N_FFT; size *= 2) {
      const half = size / 2;
      const step = N_FFT / size;
      for (let start = 0; start < N_FFT; start += size) {
        for (let k = 0; k < half; k++) {
          const c = cos[k * step]!;
          const s = sign * sin[k * step]!;
          const a = start + k;
          const b = a + half;
          const tr = re[b]! * c - im[b]! * s;
          const ti = re[b]! * s + im[b]! * c;
          re[b] = re[a]! - tr;
          im[b] = im[a]! - ti;
          re[a] = re[a]! + tr;
          im[a] = im[a]! + ti;
        }
      }
    }
  }
}

const fft = new Fft();
const hann = new Float64Array(N_FFT).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N_FFT));

/** torch.stft with center, reflect padding and a periodic Hann window, as [1, BINS, frames, 2]. */
function stft(x: Float32Array): { data: Float32Array; frames: number } {
  const pad = N_FFT / 2;
  const reflect = x.length > pad;
  const at = (i: number) => {
    let j = i - pad;
    if (j < 0) j = reflect ? -j : -1;
    else if (j >= x.length) j = reflect ? 2 * (x.length - 1) - j : -1;
    return j < 0 ? 0 : x[j]!;
  };
  const frames = 1 + Math.floor(x.length / HOP);
  const data = new Float32Array(BINS * frames * 2);
  const re = new Float64Array(N_FFT);
  const im = new Float64Array(N_FFT);
  for (let t = 0; t < frames; t++) {
    for (let i = 0; i < N_FFT; i++) {
      re[i] = at(t * HOP + i) * hann[i]!;
      im[i] = 0;
    }
    fft.run(re, im, -1);
    for (let k = 0; k < BINS; k++) {
      data[(k * frames + t) * 2] = re[k]!;
      data[(k * frames + t) * 2 + 1] = im[k]!;
    }
  }
  return { data, frames };
}

/** torch.istft with center, cut to `length`. */
function istft(spec: Float32Array, frames: number, length: number): Float32Array {
  const pad = N_FFT / 2;
  const total = N_FFT + HOP * (frames - 1);
  const y = new Float64Array(total);
  const envelope = new Float64Array(total);
  const re = new Float64Array(N_FFT);
  const im = new Float64Array(N_FFT);
  for (let t = 0; t < frames; t++) {
    for (let k = 0; k < BINS; k++) {
      re[k] = spec[(k * frames + t) * 2]!;
      im[k] = k === 0 || k === BINS - 1 ? 0 : spec[(k * frames + t) * 2 + 1]!;
    }
    for (let k = 1; k < BINS - 1; k++) {
      re[N_FFT - k] = re[k]!;
      im[N_FFT - k] = -im[k]!;
    }
    fft.run(re, im, 1);
    for (let i = 0; i < N_FFT; i++) {
      y[t * HOP + i]! += (re[i]! / N_FFT) * hann[i]!;
      envelope[t * HOP + i]! += hann[i]! * hann[i]!;
    }
  }
  const out = new Float32Array(length);
  for (let i = 0; i < length && pad + i < total; i++) out[i] = y[pad + i]! / envelope[pad + i]!;
  return out;
}

/** Where each window starts, the last one ending at the end. */
function starts(length: number): number[] {
  if (length <= WINDOW) return [0];
  const out: number[] = [];
  for (let start = 0; start < length - WINDOW; start += WINDOW - OVERLAP) out.push(start);
  out.push(length - WINDOW);
  return out;
}

/** The speech in a recording, at its own rate and length, without the noise and music around it. */
export async function clean(input: Pcm, report: Report, devices: Device[] = defaultDevices()): Promise<Float32Array> {
  const x = input.rate === RATE ? input.samples : resample(input.samples, input.rate, RATE);
  const windows = starts(x.length);
  const out = new Float64Array(x.length);
  const weight = new Float64Array(x.length);
  report.progress(0, windows.length);
  await withModel(join(modelsDir, "clean", "voice_isolator.onnx"), devices, report, async (session) => {
    out.fill(0);
    weight.fill(0);
    for (const [index, start] of windows.entries()) {
      const piece = x.subarray(start, start + WINDOW);
      const { data, frames } = stft(piece);
      const result = await session.run({ spec: new Tensor("float32", data, [1, BINS, frames, 2]) });
      const voice = istft(result.correction?.data as Float32Array, frames, piece.length);
      // Linear fades across each overlap, the way the model's own enhance() joins its windows.
      const w = new Float64Array(piece.length).fill(1);
      if (index > 0) {
        const fadeIn = windows[index - 1]! + WINDOW - OVERLAP - start;
        w.fill(0, 0, fadeIn);
        for (let i = 0; i < OVERLAP; i++) w[fadeIn + i] = i / (OVERLAP - 1);
      }
      if (start + WINDOW < x.length) for (let i = 0; i < OVERLAP; i++) w[WINDOW - OVERLAP + i] = 1 - i / (OVERLAP - 1);
      for (let i = 0; i < piece.length; i++) {
        out[start + i]! += (piece[i]! + voice[i]!) * w[i]!;
        weight[start + i]! += w[i]!;
      }
      report.progress((index + 1) / windows.length, windows.length);
    }
  });
  const speech = Float32Array.from(out, (value, i) => value / Math.max(weight[i]!, 1e-6));
  if (input.rate === RATE) return speech;
  const back = resample(speech, RATE, input.rate);
  return Float32Array.from(input.samples, (_, i) => back[i] ?? 0);
}
