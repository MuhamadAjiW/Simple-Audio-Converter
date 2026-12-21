/** Feature rows, one per frame, stored frame after frame. */
export type Frames = { count: number; width: number; data: Float32Array };

/** A discrete Fourier transform of any length, by mixed-radix Cooley-Tukey. */
export class Fft {
  readonly size: number;
  private readonly factors: number[] = [];
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  private readonly sumRe: Float64Array;
  private readonly sumIm: Float64Array;
  private readonly zeros: Float64Array;

  constructor(size: number) {
    this.size = size;
    for (let rest = size, factor = 2; rest > 1; ) {
      if (rest % factor === 0) {
        this.factors.push(factor);
        rest /= factor;
      } else factor++;
    }
    this.cos = new Float64Array(size);
    this.sin = new Float64Array(size);
    for (let i = 0; i < size; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / size);
      this.sin[i] = Math.sin((2 * Math.PI * i) / size);
    }
    const widest = Math.max(1, ...this.factors);
    this.sumRe = new Float64Array(widest);
    this.sumIm = new Float64Array(widest);
    this.zeros = new Float64Array(size);
  }

  /** Writes the transform of a real signal of `size` samples. */
  real(input: Float64Array, re: Float64Array, im: Float64Array): void {
    this.step(this.size, input, this.zeros, 0, 1, re, im, 0, 0);
  }

  private step(
    n: number,
    inRe: Float64Array,
    inIm: Float64Array,
    from: number,
    stride: number,
    re: Float64Array,
    im: Float64Array,
    to: number,
    level: number,
  ): void {
    if (n === 1) {
      re[to] = inRe[from] ?? 0;
      im[to] = inIm[from] ?? 0;
      return;
    }
    const radix = this.factors[level] ?? n;
    const span = n / radix;
    for (let r = 0; r < radix; r++) {
      this.step(span, inRe, inIm, from + r * stride, stride * radix, re, im, to + r * span, level + 1);
    }
    const { cos, sin, size, sumRe, sumIm } = this;
    const twiddle = size / n;
    const turn = size / radix;
    for (let k = 0; k < span; k++) {
      for (let r = 0; r < radix; r++) {
        const at = to + r * span + k;
        const w = (r * k * twiddle) % size;
        const c = cos[w] as number;
        const s = sin[w] as number;
        const yRe = re[at] as number;
        const yIm = im[at] as number;
        sumRe[r] = yRe * c + yIm * s;
        sumIm[r] = yIm * c - yRe * s;
      }
      for (let q = 0; q < radix; q++) {
        let outRe = 0;
        let outIm = 0;
        for (let r = 0; r < radix; r++) {
          const w = (r * q * turn) % size;
          const c = cos[w] as number;
          const s = sin[w] as number;
          const tRe = sumRe[r] as number;
          const tIm = sumIm[r] as number;
          outRe += tRe * c + tIm * s;
          outIm += tIm * c - tRe * s;
        }
        re[to + k + span * q] = outRe;
        im[to + k + span * q] = outIm;
      }
    }
  }
}

/** A Hann window; periodic as torch.hann_window makes it, symmetric as Kaldi's Povey window starts. */
export function hann(length: number, periodic: boolean): Float64Array {
  const window = new Float64Array(length);
  const denominator = periodic ? length : length - 1;
  for (let i = 0; i < length; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / denominator);
  return window;
}

/** Mirrors `pad` samples onto each end, leaving out the edge sample, as torch's reflect padding does. */
export function reflect(samples: Float32Array, pad: number): Float32Array {
  if (samples.length <= pad) throw new Error("The recording is too short");
  const out = new Float32Array(samples.length + 2 * pad);
  out.set(samples, pad);
  for (let i = 0; i < pad; i++) {
    out[pad - 1 - i] = samples[i + 1] as number;
    out[pad + samples.length + i] = samples[samples.length - 2 - i] as number;
  }
  return out;
}

/** Runs `each` on the spectrum of every frame, as torch.stft with center off. */
export function stft(
  samples: Float32Array,
  nFft: number,
  hop: number,
  window: Float64Array,
  each: (frame: number, re: Float64Array, im: Float64Array) => void,
): number {
  const count = samples.length < window.length ? 0 : 1 + Math.floor((samples.length - window.length) / hop);
  const fft = new Fft(nFft);
  const frame = new Float64Array(nFft);
  const re = new Float64Array(nFft);
  const im = new Float64Array(nFft);
  for (let f = 0; f < count; f++) {
    const start = f * hop;
    for (let i = 0; i < window.length; i++) frame[i] = (samples[start + i] as number) * (window[i] as number);
    fft.real(frame, re, im);
    each(f, re, im);
  }
  return count;
}

const slaneyStep = 200 / 3;
const slaneyLogStep = Math.log(6.4) / 27;

function slaneyMel(hz: number): number {
  return hz >= 1000 ? 15 + Math.log(hz / 1000) / slaneyLogStep : hz / slaneyStep;
}

function slaneyHz(mel: number): number {
  return mel >= 15 ? 1000 * Math.exp(slaneyLogStep * (mel - 15)) : mel * slaneyStep;
}

/** librosa.filters.mel with its defaults: Slaney's mel scale and area normalization. Rows are bands. */
export function slaneyFilters(rate: number, nFft: number, bands: number, fmin: number, fmax: number): Float64Array[] {
  const bins = nFft / 2 + 1;
  const low = slaneyMel(fmin);
  const high = slaneyMel(fmax);
  const edges = Array.from({ length: bands + 2 }, (_, i) => slaneyHz(low + ((high - low) * i) / (bands + 1)));
  return Array.from({ length: bands }, (_, band) => {
    const [left, center, right] = [edges[band], edges[band + 1], edges[band + 2]] as [number, number, number];
    const norm = 2 / (right - left);
    const row = new Float64Array(bins);
    for (let bin = 0; bin < bins; bin++) {
      const hz = (bin * rate) / nFft;
      const weight = Math.min((hz - left) / (center - left), (right - hz) / (right - center));
      row[bin] = Math.max(0, weight) * norm;
    }
    return row;
  });
}

function kaldiMel(hz: number): number {
  return 1127 * Math.log(1 + hz / 700);
}

/** torchaudio.compliance.kaldi.get_mel_banks without warping. Rows are bands over nFft / 2 bins. */
export function kaldiFilters(rate: number, nFft: number, bands: number, fmin: number, fmax: number): Float64Array[] {
  const low = kaldiMel(fmin);
  const delta = (kaldiMel(fmax) - low) / (bands + 1);
  return Array.from({ length: bands }, (_, band) => {
    const left = low + band * delta;
    const center = left + delta;
    const right = center + delta;
    const row = new Float64Array(nFft / 2);
    for (let bin = 0; bin < row.length; bin++) {
      const mel = kaldiMel((bin * rate) / nFft);
      row[bin] = Math.max(0, Math.min((mel - left) / (center - left), (right - mel) / (right - center)));
    }
    return row;
  });
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/** torchaudio.functional.resample with its defaults: a Hann-windowed sinc, 6 zero crossings, rolloff 0.99. */
export function resample(samples: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return samples.slice();
  const divisor = gcd(from, to);
  const orig = from / divisor;
  const next = to / divisor;
  const zeros = 6;
  const base = Math.min(orig, next) * 0.99;
  const width = Math.ceil((zeros * orig) / base);
  const taps = 2 * width + orig;
  const kernels = Array.from({ length: next }, (_, phase) => {
    const kernel = new Float64Array(taps);
    for (let tap = 0; tap < taps; tap++) {
      let t = (-phase / next + (tap - width) / orig) * base;
      t = Math.max(-zeros, Math.min(zeros, t));
      const window = Math.cos((t * Math.PI) / zeros / 2) ** 2;
      t *= Math.PI;
      kernel[tap] = (t === 0 ? 1 : Math.sin(t) / t) * window * (base / orig);
    }
    return kernel;
  });
  const length = Math.ceil((next * samples.length) / orig);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const kernel = kernels[i % next] as Float64Array;
    const start = Math.floor(i / next) * orig - width;
    let sum = 0;
    for (let tap = 0; tap < taps; tap++) {
      const at = start + tap;
      if (at >= 0 && at < samples.length) sum += (samples[at] as number) * (kernel[tap] as number);
    }
    out[i] = sum;
  }
  return out;
}
