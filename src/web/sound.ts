import { writeWav } from "../shared/audio.ts";
import { h } from "./dom.ts";

/** A sound the page holds: its samples, its WAV bytes, an address to play them from, and its loudness for drawing. */
export type Sound = {
  name: string;
  samples: Float32Array;
  rate: number;
  wav: Blob;
  url: string;
  peaks: Float32Array;
  duration: number;
};

/** One of the sounds a result compares, under its name. */
export type Track = { label: () => string; sound: Sound };

/** Decodes any sound the browser can play, at `rate` or the device's, mixed to mono. */
export async function decode(blob: Blob, name: string, rate?: number): Promise<Sound> {
  const context = new AudioContext(rate ? { sampleRate: rate } : {});
  try {
    const buffer = await context.decodeAudioData(await blob.arrayBuffer());
    const samples = new Float32Array(buffer.length);
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const data = buffer.getChannelData(channel);
      for (let i = 0; i < data.length; i++) samples[i]! += data[i]! / buffer.numberOfChannels;
    }
    return soundOf(samples, buffer.sampleRate, name);
  } finally {
    void context.close();
  }
}

/** Keeps samples as 16-bit WAV with their loudness. */
export function soundOf(samples: Float32Array, rate: number, name: string): Sound {
  const wav = new Blob([writeWav({ rate, samples })], { type: "audio/wav" });
  return {
    name,
    samples,
    rate,
    wav,
    url: URL.createObjectURL(wav),
    peaks: peaksOf(samples),
    duration: samples.length / rate,
  };
}

/** The loudest sample in each of 600 even spans. */
function peaksOf(samples: Float32Array): Float32Array {
  const peaks = new Float32Array(Math.min(600, Math.max(1, samples.length)));
  const span = samples.length / peaks.length;
  for (let i = 0; i < samples.length; i++) {
    const at = Math.min(peaks.length - 1, Math.floor(i / span));
    const value = Math.abs(samples[i]!);
    if (value > peaks[at]!) peaks[at] = value;
  }
  return peaks;
}

/** `count` bar heights from 0 to 1, scaled to the loudest bar so quiet files still show. */
function heights(peaks: Float32Array, count: number): number[] {
  const bars = Array.from({ length: count }, (_, bar) => {
    let top = 0;
    const end = Math.max(Math.floor(((bar + 1) * peaks.length) / count), Math.floor((bar * peaks.length) / count) + 1);
    for (let i = Math.floor((bar * peaks.length) / count); i < end && i < peaks.length; i++) top = Math.max(top, peaks[i]!);
    return top;
  });
  const loudest = Math.max(...bars, 1e-4);
  return bars.map((bar) => Math.max(0.06, (bar / loudest) ** 0.8));
}

/** Fills each layer with one bar per 5 px of `wave`, again whenever it resizes. */
export function drawBars(wave: HTMLElement, peaks: Float32Array | null, layers: HTMLElement[]) {
  let drawn = 0;
  const draw = (width: number) => {
    const count = Math.max(12, Math.min(200, Math.floor(width / 5)));
    if (count === drawn) return;
    drawn = count;
    const values = peaks ? heights(peaks, count) : Array<number>(count).fill(0.35);
    for (const layer of layers) {
      layer.replaceChildren(...values.map(() => h("span")));
      // The bars grow from a line into place.
      requestAnimationFrame(() =>
        values.forEach((value, at) => {
          (layer.children[at] as HTMLElement).style.height = `${value * 100}%`;
        }),
      );
    }
  };
  new ResizeObserver(([entry]) => entry && draw(entry.contentRect.width)).observe(wave);
}

// One sound plays at a time.
let sounding: HTMLAudioElement | null = null;
export function claim(audio: HTMLAudioElement) {
  if (sounding && sounding !== audio) sounding.pause();
  sounding = audio;
}
