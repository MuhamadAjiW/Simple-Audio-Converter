import { Fft, type Frames, hann, kaldiFilters, reflect, slaneyFilters, stft } from "./dsp.ts";

function applyFilters(filters: Float64Array[], power: Float64Array, row: Float32Array, at: number) {
  for (let band = 0; band < filters.length; band++) {
    const filter = filters[band] as Float64Array;
    let sum = 0;
    for (let bin = 0; bin < filter.length; bin++) sum += (filter[bin] as number) * (power[bin] as number);
    row[at + band] = sum;
  }
}

/** whisper.log_mel_spectrogram(n_mels=128) of 16 kHz speech, what the speech tokenizer reads. */
export function tokenizerMel(samples: Float32Array): Frames {
  const nFft = 400;
  const filters = slaneyFilters(16000, nFft, 128, 0, 8000);
  const padded = reflect(samples, nFft / 2);
  const total = 1 + Math.floor((padded.length - nFft) / 160);
  // Whisper drops the last frame.
  const count = total - 1;
  const data = new Float32Array(count * 128);
  const power = new Float64Array(nFft / 2 + 1);
  stft(padded, nFft, 160, hann(nFft, true), (frame, re, im) => {
    if (frame >= count) return;
    for (let bin = 0; bin < power.length; bin++) power[bin] = (re[bin] as number) ** 2 + (im[bin] as number) ** 2;
    applyFilters(filters, power, data, frame * 128);
  });
  let max = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < data.length; i++) {
    const value = Math.log10(Math.max(data[i] as number, 1e-10));
    data[i] = value;
    if (value > max) max = value;
  }
  for (let i = 0; i < data.length; i++) data[i] = (Math.max(data[i] as number, max - 8) + 4) / 4;
  return { count, width: 128, data };
}

/**
 * matcha.utils.audio.mel_spectrogram of 24 kHz speech as Fun-CosyVoice3's feat_extractor sets it:
 * n_fft 1920, hop 480, 80 bands, fmin 0 and fmax null, so up to 12 kHz.
 */
export function voiceMel(samples: Float32Array): Frames {
  const nFft = 1920;
  const hop = 480;
  const filters = slaneyFilters(24000, nFft, 80, 0, 12000);
  const padded = reflect(samples, (nFft - hop) / 2);
  const magnitude = new Float64Array(nFft / 2 + 1);
  const rows: Float32Array[] = [];
  stft(padded, nFft, hop, hann(nFft, true), (_frame, re, im) => {
    for (let bin = 0; bin < magnitude.length; bin++) {
      magnitude[bin] = Math.sqrt((re[bin] as number) ** 2 + (im[bin] as number) ** 2 + 1e-9);
    }
    const row = new Float32Array(80);
    applyFilters(filters, magnitude, row, 0);
    for (let band = 0; band < 80; band++) row[band] = Math.log(Math.max(row[band] as number, 1e-5));
    rows.push(row);
  });
  const data = new Float32Array(rows.length * 80);
  rows.forEach((row, frame) => {
    data.set(row, frame * 80);
  });
  return { count: rows.length, width: 80, data };
}

/**
 * torchaudio.compliance.kaldi.fbank(num_mel_bins=80, dither=0) of 16 kHz speech, less its mean over
 * time, what CAM++ reads.
 */
export function speakerFbank(samples: Float32Array): Frames {
  const length = 400;
  const shift = 160;
  const nFft = 512;
  const bands = 80;
  const filters = kaldiFilters(16000, nFft, bands, 20, 8000);
  const window = hann(length, false).map((value) => value ** 0.85);
  const count = samples.length < length ? 0 : 1 + Math.floor((samples.length - length) / shift);
  if (count === 0) throw new Error("The voice recording is too short");
  const fft = new Fft(nFft);
  const frame = new Float64Array(nFft);
  const re = new Float64Array(nFft);
  const im = new Float64Array(nFft);
  const power = new Float64Array(nFft / 2);
  const data = new Float32Array(count * bands);
  for (let f = 0; f < count; f++) {
    const start = f * shift;
    let mean = 0;
    for (let i = 0; i < length; i++) mean += samples[start + i] as number;
    mean /= length;
    for (let i = 0; i < length; i++) frame[i] = (samples[start + i] as number) - mean;
    for (let i = length - 1; i > 0; i--) frame[i] = (frame[i] as number) - 0.97 * (frame[i - 1] as number);
    frame[0] = (frame[0] as number) * (1 - 0.97);
    for (let i = 0; i < length; i++) frame[i] = (frame[i] as number) * (window[i] as number);
    fft.real(frame, re, im);
    for (let bin = 0; bin < power.length; bin++) power[bin] = (re[bin] as number) ** 2 + (im[bin] as number) ** 2;
    applyFilters(filters, power, data, f * bands);
    for (let band = 0; band < bands; band++) {
      const at = f * bands + band;
      data[at] = Math.log(Math.max(data[at] as number, 1.1920928955078125e-7));
    }
  }
  for (let band = 0; band < bands; band++) {
    let mean = 0;
    for (let f = 0; f < count; f++) mean += data[f * bands + band] as number;
    mean /= count;
    for (let f = 0; f < count; f++) data[f * bands + band] = (data[f * bands + band] as number) - mean;
  }
  return { count, width: bands, data };
}
