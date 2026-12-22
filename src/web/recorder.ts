import { clock, fail, h, icon } from "./dom.ts";
import { t } from "./i18n/translate.ts";

/** A recording in progress: what shows it, and how to stop it. */
export type Recording = { parts: HTMLElement[]; stop: () => void };

/** Records from the microphone until Stop, then hands the recording over. */
export async function record(done: (blob: Blob) => void): Promise<Recording | null> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    fail(t("The microphone is not available."));
    return null;
  }
  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  const context = new AudioContext();
  const analyser = context.createAnalyser();
  analyser.fftSize = 2048;
  context.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  const levels: number[] = [];
  const started = performance.now();
  let frame = 0;
  let sampled = 0;

  const bars = h("div", "bars");
  const wave = h("div", "wave", bars);
  const time = h("b", "", "0:00");
  const stop = h("button", "button quiet", icon("stop"), () => t("Stop"));
  stop.type = "button";
  stop.onclick = () => recorder.stop();

  // A level every 60 ms scrolls in from the right.
  const tick = (now: number) => {
    frame = requestAnimationFrame(tick);
    time.textContent = clock((now - started) / 1000);
    if (now - sampled < 60) return;
    sampled = now;
    analyser.getFloatTimeDomainData(samples);
    let sum = 0;
    for (const sample of samples) sum += sample * sample;
    levels.push(Math.min(1, Math.sqrt(sum / samples.length) * 5) ** 0.7);
    const count = Math.max(12, Math.floor(wave.clientWidth / 5));
    const shown = levels.slice(-count);
    bars.replaceChildren(
      ...shown.map((level) => {
        const bar = h("span");
        bar.style.height = `${Math.max(6, level * 100)}%`;
        return bar;
      }),
    );
  };
  frame = requestAnimationFrame(tick);

  recorder.ondataavailable = (event) => chunks.push(event.data);
  recorder.onstop = () => {
    cancelAnimationFrame(frame);
    void context.close();
    for (const track of stream.getTracks()) track.stop();
    done(new Blob(chunks, { type: recorder.mimeType }));
  };
  recorder.start();
  return { parts: [h("span", "dot"), wave, h("span", "time", time), stop], stop: () => recorder.stop() };
}
