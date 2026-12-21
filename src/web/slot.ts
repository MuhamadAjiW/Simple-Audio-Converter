import { writeWav } from "../shared/audio.ts";
import { clock, fail, h, icon, iconButton } from "./dom.ts";
import { Player } from "./player.ts";
import { decode, type Sound } from "./sound.ts";

type SlotState =
  | { phase: "empty" }
  | { phase: "decoding" }
  | { phase: "recording"; recorder: MediaRecorder; stop: () => void }
  | { phase: "ready"; sound: Sound; player: Player };

/** Where a sound comes in: a file, a drop or a recording, then its player. */
export class Slot {
  state: SlotState = { phase: "empty" };
  readonly name: string;
  private readonly label: string;

  constructor(
    private readonly el: HTMLElement,
    private readonly changed: () => void,
    private readonly options: { used?: number; rate?: number } = {},
  ) {
    this.name = el.dataset.name!;
    this.label = el.dataset.label!;
    this.render();
  }

  get sound(): Sound | null {
    return this.state.phase === "ready" ? this.state.sound : null;
  }

  /** Where the part of the sound that is used starts, in seconds. */
  get start(): number {
    return this.state.phase === "ready" ? this.state.player.start : 0;
  }

  /** The WAV to send: the part of the sound that is used, or all of it. */
  upload(): Blob | null {
    const sound = this.sound;
    const used = this.options.used;
    if (!sound) return null;
    if (!used || sound.duration <= used) return sound.wav;
    const from = Math.round(this.start * sound.rate);
    const samples = sound.samples.subarray(from, from + used * sound.rate);
    return new Blob([writeWav({ rate: sound.rate, samples })], { type: "audio/wav" });
  }

  private set(state: SlotState) {
    if (this.state.phase === "ready") {
      this.state.player.stop();
      URL.revokeObjectURL(this.state.sound.url);
    }
    this.state = state;
    this.render();
    this.changed();
  }

  async load(blob: Blob, name: string) {
    this.set({ phase: "decoding" });
    try {
      const sound = await decode(blob, name, this.options.rate);
      const player = new Player(sound, { used: this.options.used });
      player.onWindow = () => this.changed();
      this.set({ phase: "ready", sound, player });
    } catch {
      this.set({ phase: "empty" });
      fail(`${name} has no sound this app can read.`);
    }
  }

  private async record() {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      fail("The microphone is not available.");
      return;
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
    const stop = h("button", "button quiet", icon("stop"), "Stop");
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
      void this.load(new Blob(chunks, { type: recorder.mimeType }), "Recording");
    };
    recorder.start();
    this.set({ phase: "recording", recorder, stop: () => recorder.stop() });
    this.el.querySelector(".recording")?.replaceChildren(h("span", "dot"), wave, h("span", "time", time), stop);
  }

  private render() {
    const right =
      this.state.phase === "ready"
        ? this.state.sound.name
        : this.state.phase === "recording"
          ? "Recording"
          : this.state.phase === "decoding"
            ? "Reading…"
            : "";
    const label = h("div", "label", h("span", "", this.label), h("span", "", right));
    if (this.state.phase === "ready") {
      const remove = iconButton("close", "Remove");
      remove.onclick = () => this.set({ phase: "empty" });
      this.state.player.el.append(remove);
      this.el.replaceChildren(label, this.state.player.el);
      return;
    }
    if (this.state.phase === "recording") {
      this.el.replaceChildren(label, h("div", "player recording"));
      return;
    }
    const input = h("input");
    input.type = "file";
    input.accept = "audio/*,video/*";
    input.hidden = true;
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) void this.load(file, file.name);
    };
    const choose = h("button", "button", icon("upload"), "Choose file");
    choose.type = "button";
    choose.onclick = () => input.click();
    const record = h("button", "button", icon("microphone"), "Record");
    record.type = "button";
    record.onclick = () => void this.record();
    const drop = h("div", "drop", choose, record, h("span", "hint", "or drop a file"), input);
    for (const button of [choose, record]) button.disabled = this.state.phase === "decoding";
    drop.ondragover = (event) => {
      event.preventDefault();
      drop.classList.add("over");
    };
    drop.ondragleave = () => drop.classList.remove("over");
    drop.ondrop = (event) => {
      event.preventDefault();
      drop.classList.remove("over");
      const file = event.dataTransfer?.files[0];
      if (file) void this.load(file, file.name);
    };
    this.el.replaceChildren(label, drop);
  }
}
