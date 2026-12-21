import { writeWav } from "./audio.ts";
import type { Progress } from "./jobs.ts";
import { defaults, MAX_SEED, ranges, type Settings } from "./settings.ts";
import type { Setup } from "./setup.ts";
import { paragraphsOf } from "./text.ts";

type View = "speak" | "convert" | "clean";
const views: View[] = ["speak", "convert", "clean"];

/** A sound the page holds: its samples, its WAV bytes, an address to play them from, and its loudness for drawing. */
type Sound = {
  name: string;
  samples: Float32Array;
  rate: number;
  wav: Blob;
  url: string;
  peaks: Float32Array;
  duration: number;
};

/** One of the sounds a result compares, under its name. */
type Track = { label: string; sound: Sound };

/** A finished job: the sound it made and what the page shows beside it. */
type Take = {
  title: string;
  sound: Sound;
  device: string;
  seconds: number;
  marks: number[];
  /** The sounds to compare, such as the recording a conversion started from and its result. */
  tracks?: Track[];
  inputs: FormData;
};

const VOICE_SECONDS = 10;
// The cleaning model's rate, so its input and output need no resampling.
const CLEAN_RATE = 48000;

const paths = {
  play: '<path d="M8 5.5v13l10-6.5Z"/>',
  pause: '<path d="M8 5.5v13M16 5.5v13"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  upload: '<path d="M12 20V9m-4.5 4.5L12 9l4.5 4.5M5 4.5h14"/>',
  microphone: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="1.5"/>',
  download: '<path d="M12 4v11m-4.5-4.5L12 15l4.5-4.5M5 19.5h14"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4v4.5H15"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  alert: '<path d="M12 7v6M12 16.5v.2"/>',
};

function icon(name: keyof typeof paths, filled = false): SVGSVGElement {
  const template = document.createElement("template");
  template.innerHTML = `<svg viewBox="0 0 24 24" class="${filled ? "filled" : ""}" aria-hidden="true">${paths[name]}</svg>`;
  return template.content.firstElementChild as SVGSVGElement;
}

function h<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children);
  return element;
}

function iconButton(name: keyof typeof paths, label: string, filled = false): HTMLButtonElement {
  const button = h("button", "icon-button", icon(name, filled));
  button.type = "button";
  button.setAttribute("aria-label", label);
  button.title = label;
  return button;
}

const clock = (seconds: number) => {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
};
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

const toast = $(document, ".toast");
let toastTimer = 0;
function fail(message: string) {
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.hidden = true), 6000);
}

function $<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  return root.querySelector(selector) as T;
}

/** Decodes any sound the browser can play, at `rate` or the device's, mixed to mono. */
async function decode(blob: Blob, name: string, rate?: number): Promise<Sound> {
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
function soundOf(samples: Float32Array, rate: number, name: string): Sound {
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
function drawBars(wave: HTMLElement, peaks: Float32Array | null, layers: HTMLElement[]) {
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
function claim(audio: HTMLAudioElement) {
  if (sounding && sounding !== audio) sounding.pause();
  sounding = audio;
}

/** A sound's player: the toggle, its waveform as the position slider, the time, and optional marks. */
class Player {
  readonly el: HTMLElement;
  private readonly audio: HTMLAudioElement;
  private readonly wave: HTMLElement;
  private readonly seek: HTMLInputElement;
  private readonly toggle: HTMLButtonElement;
  private readonly time: HTMLElement;
  private readonly dots: HTMLElement[] = [];
  private readonly span: number;
  private from = 0;
  /** Called when the window of the sound that is used moves. */
  onWindow: () => void = () => {};

  constructor(
    private readonly sound: Sound,
    options: { big?: boolean; used?: number; marks?: number[]; extra?: HTMLElement[] } = {},
  ) {
    this.audio = new Audio(sound.url);
    this.toggle = h("button", "toggle", icon("play", true));
    this.toggle.type = "button";
    this.toggle.setAttribute("aria-label", "Play");
    const bars = h("div", "bars");
    const played = h("div", "bars played");
    this.seek = h("input", "seek");
    this.seek.type = "range";
    this.seek.min = "0";
    this.seek.max = String(sound.duration);
    this.seek.step = "any";
    this.seek.value = "0";
    this.seek.setAttribute("aria-label", `Position in ${sound.name}`);
    this.wave = h("div", "wave");
    this.wave.append(bars, played, h("div", "playhead"), this.seek);
    this.span = options.used && sound.duration > options.used ? options.used : 0;
    if (this.span) this.wave.append(this.windowBox(this.span));
    if (options.marks?.length) {
      const marks = h("div", "marks");
      for (const mark of options.marks) {
        const dot = h("span");
        dot.style.left = `${(mark / sound.duration) * 100}%`;
        dot.dataset.at = String(mark);
        this.dots.push(dot);
        marks.append(dot);
      }
      this.wave.append(marks);
    }
    drawBars(this.wave, sound.peaks, [bars, played]);
    this.time = h("span", "time", clock(sound.duration));
    this.el = h("div", `player${options.big ? " big" : ""}`);
    this.el.append(this.toggle, this.wave, this.time, ...(options.extra ?? []));

    this.toggle.onclick = () => (this.audio.paused ? this.play() : this.audio.pause());
    this.seek.oninput = () => {
      this.audio.currentTime = Number(this.seek.value);
      this.paint();
    };
    this.audio.onplay = () => {
      this.toggle.replaceChildren(icon("pause", true));
      this.toggle.setAttribute("aria-label", "Pause");
      this.loop();
    };
    this.audio.onpause = () => {
      this.toggle.replaceChildren(icon("play", true));
      this.toggle.setAttribute("aria-label", "Play");
    };
  }

  /** Where the window of the sound that is used starts, in seconds. */
  get start() {
    return this.from;
  }

  /** The box over the part of the sound that is used, which drags along the waveform. */
  private windowBox(span: number) {
    const duration = this.sound.duration;
    const box = h("div", "used", h("b", "", `${span} s`));
    box.style.width = `calc(${(span / duration) * 100}% + 8px)`;
    box.tabIndex = 0;
    box.setAttribute("role", "slider");
    box.setAttribute("aria-label", `The ${span} s of ${this.sound.name} that is used`);
    box.setAttribute("aria-valuemin", "0");
    box.setAttribute("aria-valuemax", String(Math.floor(duration - span)));
    const place = (at: number) => {
      this.from = Math.max(0, Math.min(duration - span, at));
      box.style.left = `calc(${(this.from / duration) * 100}% - 4px)`;
      box.setAttribute("aria-valuenow", String(Math.round(this.from)));
      box.setAttribute("aria-valuetext", `From ${clock(this.from)}`);
      this.onWindow();
    };
    place(0);
    box.onpointerdown = (down) => {
      down.preventDefault();
      box.setPointerCapture(down.pointerId);
      const rect = this.wave.getBoundingClientRect();
      const before = this.from;
      let dragged = false;
      box.classList.add("held");
      box.onpointermove = (move) => {
        const dx = move.clientX - down.clientX;
        if (Math.abs(dx) > 3) dragged = true;
        if (dragged) place(before + (dx / rect.width) * duration);
      };
      box.onpointerup = (up) => {
        box.onpointermove = null;
        box.onpointerup = null;
        box.classList.remove("held");
        // A click without a drag seeks, as it does on the rest of the waveform.
        this.audio.currentTime = dragged ? this.from : ((up.clientX - rect.left) / rect.width) * duration;
        this.paint();
      };
    };
    box.onkeydown = (event) => {
      const step = event.shiftKey ? 2 : 0.5;
      const moves: Record<string, number> = {
        ArrowLeft: this.from - step,
        ArrowRight: this.from + step,
        Home: 0,
        End: duration,
      };
      const to = moves[event.key];
      if (to === undefined) return;
      event.preventDefault();
      place(to);
      this.audio.currentTime = this.from;
      this.paint();
    };
    return box;
  }

  play() {
    claim(this.audio);
    void this.audio.play();
  }

  stop() {
    this.audio.pause();
  }

  private loop() {
    this.paint();
    if (!this.audio.paused) requestAnimationFrame(() => this.loop());
  }

  private paint() {
    const at = this.audio.currentTime;
    const share = this.sound.duration ? Math.min(1, at / this.sound.duration) : 0;
    this.wave.style.setProperty("--progress", `${share * 100}%`);
    this.wave.classList.toggle("moved", at > 0);
    this.seek.value = String(at);
    this.time.replaceChildren(h("b", "", clock(at)), ` / ${clock(this.sound.duration)}`);
    for (const dot of this.dots) dot.classList.toggle("passed", Number(dot.dataset.at) <= at);
  }
}

/** Sounds of one length stacked: their waveforms under one position, and a switch for which one plays. */
class Compare {
  readonly el: HTMLElement;
  readonly switcher: HTMLElement;
  private readonly audios: HTMLAudioElement[];
  private readonly waves: HTMLElement[] = [];
  private readonly seek: HTMLInputElement;
  private readonly toggle: HTMLButtonElement;
  private readonly time: HTMLElement;
  private active: number;
  private readonly duration: number;
  /** Called with the track that now plays. */
  onChoose: (track: Track) => void = () => {};

  constructor(
    private readonly tracks: Track[],
    options: { active: number; labelled?: boolean },
  ) {
    this.active = options.active;
    this.duration = Math.max(...tracks.map(({ sound }) => sound.duration));
    this.audios = tracks.map(({ sound }) => new Audio(sound.url));
    this.toggle = h("button", "toggle", icon("play", true));
    this.toggle.type = "button";
    this.toggle.setAttribute("aria-label", "Play");
    const lanes = h("div", "lanes");
    for (const { sound } of tracks) {
      const bars = h("div", "bars");
      const played = h("div", "bars played");
      const wave = h("div", "wave", bars, played);
      drawBars(wave, sound.peaks, [bars, played]);
      this.waves.push(wave);
      lanes.append(wave);
    }
    this.seek = h("input", "seek");
    this.seek.type = "range";
    this.seek.min = "0";
    this.seek.max = String(this.duration);
    this.seek.step = "any";
    this.seek.value = "0";
    this.seek.setAttribute("aria-label", "Position");
    const playhead = h("div", "playhead");
    lanes.append(playhead, this.seek);
    this.time = h("span", "time", clock(this.duration));
    const names = options.labelled ? [h("div", "lane-names", ...tracks.map(({ label }) => h("small", "", label)))] : [];
    this.el = h("div", "player big", this.toggle, ...names, lanes, this.time);

    this.switcher = h("div", "segments");
    this.switcher.setAttribute("role", "tablist");
    tracks.forEach(({ label }, index) => {
      const button = h("button", "", label);
      button.type = "button";
      button.onclick = () => this.choose(index);
      this.switcher.append(button);
    });

    this.toggle.onclick = () => {
      const audio = this.audios[this.active]!;
      if (audio.paused) {
        claim(audio);
        void audio.play();
      } else audio.pause();
    };
    this.seek.oninput = () => {
      for (const audio of this.audios) audio.currentTime = Number(this.seek.value);
      this.paint();
    };
    for (const audio of this.audios) {
      audio.onplay = () => {
        this.toggle.replaceChildren(icon("pause", true));
        this.loop();
      };
      audio.onpause = () => {
        if (this.audios.every((each) => each.paused)) this.toggle.replaceChildren(icon("play", true));
      };
    }
    this.choose(this.active);
  }

  /** Plays the other version from the same moment. */
  private choose(index: number) {
    const from = this.audios[this.active]!;
    const to = this.audios[index]!;
    const playing = !from.paused;
    this.active = index;
    if (from !== to) {
      to.currentTime = from.currentTime;
      from.pause();
      if (playing) {
        claim(to);
        void to.play();
      }
    }
    for (const [at, button] of [...this.switcher.children].entries()) button.classList.toggle("on", at === index);
    for (const [at, wave] of this.waves.entries()) wave.classList.toggle("on", at === index);
    this.paint();
    this.onChoose(this.tracks[index]!);
  }

  stop() {
    for (const audio of this.audios) audio.pause();
  }

  private loop() {
    this.paint();
    if (!this.audios[this.active]!.paused) requestAnimationFrame(() => this.loop());
  }

  private paint() {
    const at = this.audios[this.active]!.currentTime;
    const share = this.duration ? Math.min(1, at / this.duration) : 0;
    const lanes = this.seek.parentElement!;
    lanes.style.setProperty("--progress", `${share * 100}%`);
    lanes.classList.toggle("moved", at > 0);
    for (const [index, wave] of this.waves.entries())
      wave.style.setProperty("--progress", index === this.active ? `${share * 100}%` : "0%");
    this.seek.value = String(at);
    this.time.replaceChildren(h("b", "", clock(at)), ` / ${clock(this.duration)}`);
  }
}

type SlotState =
  | { phase: "empty" }
  | { phase: "decoding" }
  | { phase: "recording"; recorder: MediaRecorder; stop: () => void }
  | { phase: "ready"; sound: Sound; player: Player };

/** Where a sound comes in: a file, a drop or a recording, then its player. */
class Slot {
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

type Run = { phase: "idle" } | { phase: "running"; controller: AbortController; started: number };

const jobs: Job[] = [];
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

/** One view's form, its running job, its latest result and the results before it. */
class Job {
  private run: Run = { phase: "idle" };
  private readonly slots: Slot[];
  private readonly text: HTMLTextAreaElement | null;
  private readonly button: HTMLButtonElement;
  private readonly outcome: HTMLElement;
  private readonly device: HTMLElement;
  private readonly earlier: HTMLElement;
  private readonly rail: HTMLElement;
  private current: { take: Take; stop: () => void } | null = null;
  private count = 0;

  constructor(
    private readonly view: HTMLElement,
    readonly kind: View,
  ) {
    const form = $<HTMLFormElement>(view, "form");
    this.text = form.querySelector("textarea");
    this.button = $(form, ".run");
    this.outcome = $(view, ".outcome");
    this.device = $(view, ".device");
    this.earlier = $(view, ".earlier");
    this.rail = $(document, `.rail [data-go="${kind}"]`);
    this.slots = [...form.querySelectorAll<HTMLElement>(".slot")].map(
      (el) =>
        new Slot(el, () => this.render(), {
          used: el.dataset.name === "voice" ? VOICE_SECONDS : undefined,
          rate: kind === "clean" ? CLEAN_RATE : undefined,
        }),
    );
    form.oninput = () => this.render();
    form.onsubmit = (event) => {
      event.preventDefault();
      if (this.run.phase === "running") this.run.controller.abort();
      else {
        const inputs = this.inputs();
        if (inputs) void this.start(inputs);
      }
    };
    this.render();
  }

  get running() {
    return this.run.phase === "running";
  }

  /** The slots this job sends: Speak with a voice made from a description sends none. */
  private get needed(): Slot[] {
    return this.kind === "speak" && settings.voice === "description" ? [] : this.slots;
  }

  /** Whether every input has something in it. */
  private complete(): boolean {
    return (!this.text || Boolean(this.text.value.trim())) && this.needed.every((slot) => slot.sound);
  }

  private inputs(): FormData | null {
    const body = new FormData();
    if (this.text) {
      if (!this.text.value.trim()) return null;
      body.set("text", this.text.value);
      body.set("settings", JSON.stringify(settings));
    }
    for (const slot of this.needed) {
      const wav = slot.upload();
      if (!wav) return null;
      body.set(slot.name, wav, `${slot.name}.wav`);
    }
    return body;
  }

  private async start(inputs: FormData) {
    const controller = new AbortController();
    const started = performance.now();
    const source = this.slots.find((slot) => slot.name === "source")?.sound;
    // The take keeps its own address to the original, which outlives the slot's.
    const original = source ? { ...source, url: URL.createObjectURL(source.wav) } : undefined;
    this.run = { phase: "running", controller, started };
    const card = this.runningCard();
    this.settle(() => this.outcome.replaceChildren(card.el));
    for (const job of jobs) job.render();
    const poll = window.setInterval(async () => {
      this.render();
      try {
        const progress = (await (await fetch("/api/progress")).json()) as Progress | null;
        if (progress && this.run.phase === "running") card.update(progress);
      } catch {}
    }, 250);
    try {
      const response = await fetch(`/api/${this.kind}`, { method: "POST", body: inputs, signal: controller.signal });
      if (!response.ok) throw new Error((await response.text()) || `Failed with status ${response.status}`);
      this.count++;
      const marks = (response.headers.get("x-marks") ?? "").split(",").filter(Boolean).map(Number);
      const device = decodeURIComponent(response.headers.get("x-device") ?? "");
      const seconds = (performance.now() - started) / 1000;
      const blob = await response.blob();
      if (this.kind === "clean" && original) {
        const title = original.name.replace(/\.[^.]+$/, "") || "recording";
        const speech = await decode(blob, `${title}-speech.wav`, original.rate);
        const background = soundOf(
          original.samples.map((value, at) => value - (speech.samples[at] ?? 0)),
          original.rate,
          `${title}-background.wav`,
        );
        const tracks = [
          { label: "Original", sound: { ...original, name: `${title}.wav` } },
          { label: "Speech", sound: speech },
          { label: "Background", sound: background },
        ];
        this.show({ title, sound: speech, device, seconds, marks, tracks, inputs });
        return;
      }
      const base = this.kind === "speak" ? "speech" : "converted";
      const name = this.count === 1 ? `${base}.wav` : `${base}-${this.count}.wav`;
      const sound = await decode(blob, name);
      const tracks = original && [
        { label: "Original", sound: original },
        { label: "Converted", sound },
      ];
      this.show({ title: name, sound, device, seconds, marks, tracks, inputs });
    } catch (error) {
      if (controller.signal.aborted) this.settle(() => this.outcome.replaceChildren());
      else {
        const message = error instanceof TypeError ? "The app is not running." : (error as Error).message;
        this.outcome.replaceChildren(h("pre", "card failed rise", message));
      }
      if (this.current) this.restore();
    } finally {
      clearInterval(poll);
      this.run = { phase: "idle" };
      for (const job of jobs) job.render();
    }
  }

  /** The card that shows the job's parts as they finish. */
  private runningCard() {
    const toggle = h("button", "toggle", icon("play", true));
    toggle.disabled = true;
    const bars = h("div", "bars");
    const wave = h("div", "wave", bars);
    drawBars(wave, null, [bars]);
    const time = h("span", "time", "0:00");
    const status = h("span", "time");
    const steps = h("div", "steps");
    const now = h("p", "now");
    now.hidden = true;
    const title = { speak: "Speaking", convert: "Converting", clean: "Cleaning" }[this.kind];
    const unit = this.kind === "speak" ? "Part" : "Piece";
    const el = h(
      "section",
      "card result waiting rise",
      h("div", "result-head", h("strong", "", title), h("span", "tools", status)),
      h("div", "player", toggle, wave, time),
      steps,
      now,
    );
    if (this.current) this.current.stop();
    return {
      el,
      update: (progress: Progress) => {
        if (this.run.phase === "running") time.textContent = clock((performance.now() - this.run.started) / 1000);
        this.showDevice(progress.device);
        if (progress.steps === 0) return;
        if (steps.children.length !== progress.steps) {
          steps.replaceChildren(...Array.from({ length: progress.steps }, () => h("span")));
        }
        [...steps.children].forEach((step, index) => {
          const share = Math.max(0, Math.min(1, progress.done - index));
          (step as HTMLElement).style.setProperty("--fill", `${share * 100}%`);
        });
        status.textContent = `${unit} ${Math.min(progress.steps, Math.floor(progress.done) + 1)} of ${progress.steps}`;
        now.hidden = !progress.now;
        if (progress.now) now.replaceChildren("Now", h("q", "", progress.now));
      },
    };
  }

  /** Glides the title and the form to where a change of the results moves them. */
  private settle(change: () => void) {
    const moving = [$(this.view, ".head"), $(this.view, "form")];
    const before = moving.map((el) => el.getBoundingClientRect().top);
    change();
    if (reducedMotion.matches) return;
    moving.forEach((el, index) => {
      const shift = (before[index] ?? 0) - el.getBoundingClientRect().top;
      if (Math.abs(shift) < 1) return;
      el.animate([{ transform: `translateY(${shift}px)` }, { transform: "none" }], {
        duration: 360,
        easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
      });
    });
  }

  private showDevice(device: string | null) {
    this.device.hidden = !device;
    if (device && this.device.textContent !== device) this.device.textContent = device;
  }

  /** Shows a new result and moves the one before it to the earlier list. */
  private show(take: Take) {
    if (this.current) this.addEarlier(this.current.take);
    this.current = null;
    this.present(take);
  }

  /** Brings the latest result back after a failed or cancelled job. */
  private restore() {
    if (this.current) this.present(this.current.take);
  }

  private present(take: Take) {
    this.showDevice(take.device || null);
    const download = h("a", "button quiet", icon("download"), "Download");
    download.href = take.sound.url;
    download.download = take.sound.name;
    const original = take.tracks?.[0]?.sound;
    const length =
      this.kind === "convert" && original && Math.abs(original.duration - take.sound.duration) < 0.1
        ? "same length"
        : `made in ${Math.round(take.seconds)} s`;
    const tools = h("span", "tools");
    let stop: () => void;
    let body: HTMLElement;
    if (take.tracks) {
      const compare = new Compare(take.tracks, { active: 1, labelled: this.kind === "clean" });
      compare.onChoose = ({ sound }) => {
        download.href = sound.url;
        download.download = sound.name;
      };
      compare.onChoose(take.tracks[1]!);
      tools.append(compare.switcher, download);
      body = compare.el;
      stop = () => compare.stop();
    } else {
      const player = new Player(take.sound, { big: true, marks: take.marks });
      const again = iconButton("refresh", "Speak again");
      again.disabled = jobs.some((job) => job.running);
      again.onclick = () => void this.start(take.inputs);
      tools.append(again, download);
      body = player.el;
      stop = () => player.stop();
    }
    const card = h(
      "section",
      `card result rise${take.marks.length ? " with-marks" : ""}`,
      h("div", "result-head", h("strong", "", take.title), h("span", "hint", `${clock(take.sound.duration)} · ${length}`), tools),
      body,
    );
    this.outcome.replaceChildren(card);
    this.current = { take, stop };
  }

  private addEarlier(take: Take) {
    const audio = new Audio(take.sound.url);
    const play = iconButton("play", `Play ${take.sound.name}`, true);
    play.classList.add("play");
    play.onclick = () => {
      if (audio.paused) {
        claim(audio);
        void audio.play();
      } else audio.pause();
    };
    audio.onplay = () => play.replaceChildren(icon("pause", true));
    audio.onpause = () => play.replaceChildren(icon("play", true));
    const bars = h("div", "bars");
    const wave = h("div", "wave", bars);
    drawBars(wave, take.sound.peaks, [bars]);
    const download = h("a", "icon-button", icon("download"));
    download.href = take.sound.url;
    download.download = take.sound.name;
    download.setAttribute("aria-label", `Download ${take.sound.name}`);
    download.title = "Download";
    const row = h(
      "div",
      "row rise",
      play,
      h("span", "name", take.sound.name),
      wave,
      h("span", "time", clock(take.sound.duration)),
      download,
    );
    $(this.earlier, ".rows").prepend(row);
    this.earlier.hidden = false;
  }

  render() {
    const elsewhere = jobs.some((job) => job !== this && job.running);
    this.rail.classList.toggle("running", this.running);
    if (this.text) {
      // WebKit has no field-sizing, so the box takes its text's height here.
      this.text.style.height = "auto";
      this.text.style.height = `${this.text.scrollHeight}px`;
      const paragraphs = paragraphsOf(this.text.value);
      const counts = $(this.view, ".counts");
      counts.hidden = !this.text.value.trim();
      const parts = paragraphs.reduce((sum, paragraph) => sum + paragraph.length, 0);
      $(counts, ".chars").textContent = plural(this.text.value.trim().length, "character", "characters");
      $(counts, ".parts").textContent = `${plural(paragraphs.length, "paragraph", "paragraphs")} · ${plural(parts, "part", "parts")}`;
    }
    const slot = this.needed.find((each) => each.name === "voice");
    if (this.kind === "speak") $(this.view, '.slot[data-name="voice"]').hidden = !slot;
    $(this.view, ".actions .hint").textContent =
      this.kind === "convert"
        ? "Keeps the words and timing, changes the voice"
        : this.kind === "clean"
          ? "Splits speech from everything else"
          : slot?.sound && slot.sound.duration > VOICE_SECONDS
            ? `Uses ${VOICE_SECONDS} s of the voice, from ${clock(slot.start)}`
            : "";
    if (this.run.phase === "running") {
      this.button.replaceChildren(icon("stop"), `Cancel · ${Math.floor((performance.now() - this.run.started) / 1000)} s`);
      this.button.classList.add("cancel");
      this.button.disabled = false;
    } else {
      this.button.replaceChildren({ speak: "Speak", convert: "Convert", clean: "Clean" }[this.kind]);
      this.button.classList.remove("cancel");
      this.button.disabled = elsewhere || !this.complete();
    }
    const again = this.outcome.querySelector<HTMLButtonElement>('[aria-label="Speak again"]');
    if (again) again.disabled = jobs.some((job) => job.running);
  }
}

function go(view: View) {
  $(document, ".terms").hidden = true;
  for (const section of document.querySelectorAll<HTMLElement>(".view")) {
    section.hidden = section.dataset.view !== view;
  }
  for (const button of document.querySelectorAll<HTMLElement>(".rail [data-go]")) {
    if (button.dataset.go === view) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  localStorage.setItem("view", view);
}

const dark = matchMedia("(prefers-color-scheme: dark)");
function applyTheme() {
  const chosen = localStorage.getItem("theme");
  const root = document.documentElement;
  if (chosen === "light" || chosen === "dark") root.dataset.theme = chosen;
  else delete root.dataset.theme;
  root.classList.toggle("dark", chosen ? chosen === "dark" : dark.matches);
}

function startApp() {
  $(document, ".terms").hidden = true;
  $(document, ".rail").hidden = false;
  for (const view of document.querySelectorAll<HTMLElement>(".view")) {
    jobs.push(new Job(view, view.dataset.view as View));
  }
  for (const button of document.querySelectorAll<HTMLElement>(".rail [data-go]")) {
    button.onclick = () => go(button.dataset.go as View);
  }
  $(document, ".rail .theme").onclick = () => {
    localStorage.setItem("theme", document.documentElement.classList.contains("dark") ? "light" : "dark");
    applyTheme();
  };
  const last = localStorage.getItem("view") as View;
  go(views.includes(last) ? last : "speak");
  setupSheet();
  setupHelp();
}

/** Speak's settings, as the sheet shows them and the server last saved them. */
let settings: Settings = { ...defaults };
let saveTimer = 0;

function change(patch: Partial<Settings>) {
  settings = { ...settings, ...patch };
  renderSheet();
  for (const job of jobs) job.render();
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(async () => {
    const response = await fetch("/api/settings", { method: "PUT", body: JSON.stringify(settings) }).catch(() => null);
    if (!response?.ok) fail("The settings could not be saved.");
  }, 300);
}

const sheet = $(document, ".sheet");
const gear = $<HTMLButtonElement>(document, ".gear");
const labels: Record<keyof typeof ranges, (value: number) => string> = {
  guidance: (value) => value.toFixed(1),
  steps: (value) => plural(value, "step", "steps"),
  pause: (value) => `${value.toFixed(1)} s`,
};

function openSheet(open: boolean) {
  sheet.hidden = !open;
  gear.setAttribute("aria-expanded", String(open));
  gear.classList.toggle("on", open);
}

/** Shows the settings, leaving alone the field being typed in. */
function renderSheet() {
  for (const input of sheet.querySelectorAll<HTMLInputElement>("input[data-key]")) {
    const key = input.dataset.key as keyof Settings;
    if (input !== document.activeElement || input.type === "range") input.value = String(settings[key]);
    const label = input.closest(".field")?.querySelector("b");
    if (label && key in labels) label.textContent = labels[key as keyof typeof ranges](Number(settings[key]));
  }
  for (const group of sheet.querySelectorAll<HTMLElement>(".segments[data-key]")) {
    const value = settings[group.dataset.key as keyof Settings];
    for (const button of group.querySelectorAll<HTMLElement>("button")) button.classList.toggle("on", button.dataset.value === value);
  }
  const description = $<HTMLInputElement>(document, 'input[name="description"]');
  if (description !== document.activeElement) description.value = settings.description;
}

function setupSheet() {
  for (const input of sheet.querySelectorAll<HTMLInputElement>('input[type="range"]')) {
    const range = ranges[input.dataset.key as keyof typeof ranges];
    input.min = String(range.min);
    input.max = String(range.max);
    input.step = String(range.step);
    input.oninput = () => change({ [input.dataset.key!]: Number(input.value) });
  }
  const seed = $<HTMLInputElement>(sheet, 'input[data-key="seed"]');
  seed.max = String(MAX_SEED);
  seed.oninput = () => {
    const value = Number(seed.value);
    if (Number.isInteger(value) && value >= 0 && value <= MAX_SEED) change({ seed: value });
  };
  seed.onblur = () => renderSheet();
  $(sheet, ".new-seed").onclick = () => change({ seed: Math.floor(Math.random() * MAX_SEED) });
  for (const group of sheet.querySelectorAll<HTMLElement>(".segments[data-key]")) {
    for (const button of group.querySelectorAll<HTMLElement>("button")) {
      button.onclick = () => change({ [group.dataset.key!]: button.dataset.value });
    }
  }
  $(sheet, ".reset").onclick = () => change(defaults);
  $(sheet, ".close").onclick = () => openSheet(false);
  gear.onclick = () => openSheet(sheet.hidden);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !sheet.hidden) openSheet(false);
  });
  const description = $<HTMLInputElement>(document, 'input[name="description"]');
  description.oninput = () => change({ description: description.value });
  description.onblur = () => renderSheet();
  renderSheet();
}

function setupHelp() {
  const help = $(document, ".help");
  $(document, ".help-button").hidden = false;
  for (const link of help.querySelectorAll<HTMLElement>("[data-link]")) {
    link.onclick = async () => {
      const response = await fetch(`/api/open/${link.dataset.link}`, { method: "POST" }).catch(() => null);
      if (!response?.ok) fail("The browser could not be opened.");
    };
  }
  $(help, ".notices").onclick = () => {
    help.hidePopover();
    openSheet(false);
    readTerms();
  };
  setupUpdate($(help, ".update"));
}

type UpdateState =
  | { phase: "idle" }
  | { phase: "checking" }
  | { phase: "latest" }
  | { phase: "available"; version: string; size: number }
  | { phase: "downloading"; version: string; size: number; received: number }
  | { phase: "ready"; version: string }
  | { phase: "failed"; message: string };
type UpdateInfo = {
  current: string;
  install: "restart" | "android";
  state: UpdateState;
  changes: { version: string; date: string; notes: string }[];
};

/** The bullets under a release's `## What's new` heading, as plain text. */
function whatsNew(notes: string): string[] {
  const items: string[] = [];
  let inside = false;
  for (const line of notes.split(/\r?\n/)) {
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (heading) {
      if (inside) break;
      inside = /^what['’]s new$/i.test(heading[1]?.trim() ?? "");
    } else if (inside) {
      const bullet = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
      if (bullet) items.push(bullet[1] ?? "");
      else if (line.trim() && items.length) items[items.length - 1] += ` ${line.trim()}`;
    }
  }
  return items
    .map((item) =>
      item
        .replace(/<[^>]*>/g, "")
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/`([^`]*)`/g, "$1")
        .replace(/(\*\*|__|~~)(.+?)\1/g, "$2")
        .replace(/(?<![\w*])[*_](\S(?:.*?\S)?)[*_](?![\w*])/g, "$1")
        .trim(),
    )
    .filter(Boolean);
}

/** The version row of the help popup, which checks for, downloads and installs a newer release. */
function setupUpdate(box: HTMLElement) {
  let poll = 0;
  const megabytes = (bytes: number) => `${Math.round(bytes / 1e6)} MB`;
  const button = (className: string, text: string, onclick: () => void) => {
    const element = h("button", className, text);
    element.type = "button";
    element.onclick = onclick;
    return element;
  };
  const two = (top: Node | string, bottom: string) => h("span", "", top, h("br"), h("small", "", bottom));
  const call = async (path: string) => {
    const response = await fetch(`/api/update${path}`, { method: path ? "POST" : "GET" }).catch(() => null);
    if (response?.status === 204) return quit();
    if (response?.ok) render(await response.json());
  };
  const news = $(document, ".news") as HTMLDialogElement;
  const help = $(document, ".help");
  $(news, ".close").onclick = () => news.close();
  // A modal dialog closes the help popup under it, so closing the dialog brings it back.
  news.onclose = () => {
    if (!help.matches(":popover-open")) help.showPopover();
  };
  news.onclick = (event) => {
    if (event.target === news) news.close();
  };
  const whatsNewLink = (info: UpdateInfo) => {
    const listed = info.changes.map((change) => ({ ...change, items: whatsNew(change.notes) }));
    if (info.state.phase !== "available" || !listed.some(({ items }) => items.length)) return [];
    const { version, size } = info.state;
    const show = () => {
      $(news, ".news-since").textContent = `Since your version, ${info.current}`;
      $(news, ".news-list").replaceChildren(
        ...listed.map((change) => {
          const date = new Date(change.date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
          const items = change.items.length ? [h("ul", "", ...change.items.map((item) => h("li", "", item)))] : [];
          return h("section", "", h("h3", "", change.version, h("small", "", date)), ...items);
        }),
      );
      $(news, ".news-foot small").textContent = `Version ${version} · ${megabytes(size)}`;
      $(news, ".news-foot .pill").onclick = () => {
        news.close();
        void call("/download");
      };
      news.showModal();
      $(news, ".news-list").scrollTop = 0;
    };
    const label = listed.length > 1 ? `What's new in ${listed.length} versions` : "What's new";
    return [h("div", "update-row", button("text-button", label, show))];
  };
  const render = (info: UpdateInfo) => {
    const { state } = info;
    const row = (...children: (Node | string)[]) => h("div", "update-row", ...children);
    const version = h("span", "", `Version ${info.current}`);
    let rows: HTMLElement[];
    switch (state.phase) {
      case "idle":
        rows = [
          row(
            version,
            button("text-button", "Check for updates", () => void call("/check")),
          ),
        ];
        break;
      case "checking":
        rows = [row(version, h("small", "", h("i", "spinner"), "Checking…"))];
        break;
      case "latest":
        rows = [row(version, h("small", "ok", "✓ Latest version"))];
        break;
      case "available":
        rows = [
          row(
            two(
              h("span", "", h("b", "", `Version ${state.version}`), " is available"),
              `You have ${info.current} · ${megabytes(state.size)}`,
            ),
            button("pill", "Download", () => void call("/download")),
          ),
          ...whatsNewLink(info),
        ];
        break;
      case "downloading": {
        const bar = h("div", "bar", h("i"));
        (bar.firstElementChild as HTMLElement).style.width = `${(100 * state.received) / state.size}%`;
        rows = [
          row(
            two(`Downloading ${state.version}`, `${megabytes(state.received)} of ${megabytes(state.size)}`),
            button("text-button", "Cancel", () => void call("/cancel")),
          ),
          bar,
        ];
        break;
      }
      case "ready": {
        const android = info.install === "android";
        rows = [
          row(
            two(
              h("span", "", h("b", "", state.version), " is ready"),
              android ? "Android asks you to confirm" : "The app closes and opens again",
            ),
            button("pill", android ? "Install" : "Restart", () => void call("/install")),
          ),
        ];
        break;
      }
      case "failed":
        rows = [
          row(
            h("span", "error", state.message),
            button("text-button", "Try again", () => void call("/check")),
          ),
        ];
        break;
    }
    box.replaceChildren(...rows);
    window.clearTimeout(poll);
    if (state.phase === "downloading" || state.phase === "checking") poll = window.setTimeout(() => void call(""), 500);
  };
  $(document, ".help").addEventListener("toggle", (event) => {
    if ((event as ToggleEvent).newState === "open") void call("");
    else window.clearTimeout(poll);
  });
  void call("");
}

/** Closes the app: its window, or the server behind this tab, saying so in `place`. */
async function quit(place: HTMLElement = $(document, "main")) {
  const close = (window as unknown as { quitApp?: () => Promise<void> }).quitApp;
  if (close) return void close();
  await fetch("/api/quit", { method: "POST" }).catch(() => {});
  place.replaceChildren(h("h1", "", "You can close this tab."));
}

type Terms = { accepted: boolean; license: string; notice: string };
let terms: Terms;

/** Fills the license screen, showing the license first. */
function fillTerms() {
  const section = $(document, ".terms");
  const text = $(section, ".text");
  const tabs = [...section.querySelectorAll<HTMLButtonElement>(".segments button")];
  const pick = (which: "license" | "notice") => {
    text.textContent = terms[which];
    text.scrollTop = 0;
    for (const tab of tabs) tab.classList.toggle("on", tab.dataset.text === which);
  };
  for (const tab of tabs) tab.onclick = () => pick(tab.dataset.text as "license" | "notice");
  pick("license");
  return section;
}

/** The license and the notices again, from the help popup, with only a way back. */
function readTerms() {
  const section = fillTerms();
  const view = [...document.querySelectorAll<HTMLElement>(".view")].find((each) => !each.hidden)?.dataset.view as View;
  for (const each of document.querySelectorAll<HTMLElement>(".view")) each.hidden = true;
  section.classList.add("reading");
  $(section, "h1").textContent = "License and notices";
  section.hidden = false;
  $(section, ".done").onclick = () => {
    section.classList.remove("reading");
    go(view);
  };
}

/** The license and the notices, once, before anything else. */
function showTerms() {
  const section = fillTerms();
  $(section, ".accept:not(.done)").onclick = async () => {
    const response = await fetch("/api/terms", { method: "POST" });
    if (!response.ok) return fail("The choice could not be saved.");
    await setup();
    startApp();
  };
  $(section, ".decline").onclick = () => void quit(section);
  section.hidden = false;
}

/** Each page's models, by the folder they download into. A page with no models has no row. */
const modelGroups = [
  { prefix: "voxcpm2/", name: "Speak", model: "VoxCPM2" },
  { prefix: "cosyvoice/", name: "Convert", model: "CosyVoice 3" },
  { prefix: "clean/", name: "Clean", model: "Speech isolator" },
];

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const gigabytes = (bytes: number, digits: number) => String(Number((bytes / 1e9).toFixed(digits)));

function timeLeft(seconds: number) {
  return seconds < 60 ? "less than a minute left" : `about ${Math.ceil(seconds / 60)} min left`;
}

function perSecond(speed: number) {
  const megabytes = speed / 1e6;
  return `${megabytes >= 10 ? Math.round(megabytes) : megabytes.toFixed(1)} MB/s`;
}

function renderSetup(section: HTMLElement, state: Exclude<Setup, { kind: "done" }>) {
  const { files } = state;
  const total = sum(files.map((file) => file.size));
  const have = sum(files.map((file) => file.have));
  const failed = state.kind === "failed";
  const items = $(section, ".items");
  if (!items.childElementCount) {
    for (const group of modelGroups.filter(({ prefix }) => files.some(({ path }) => path.startsWith(prefix)))) {
      const row = h("div", "item", h("span", "state"), h("span", "name", group.name, h("small", "", group.model)));
      row.append(h("span", "", h("div", "bar", h("i"))), h("span", "size"));
      row.dataset.prefix = group.prefix;
      items.append(row);
    }
  }
  for (const row of items.children as HTMLCollectionOf<HTMLElement>) {
    const prefix = row.dataset.prefix!;
    const mine = files.filter(({ path }) => path.startsWith(prefix));
    const size = sum(mine.map((file) => file.size));
    const got = sum(mine.map((file) => file.have));
    const active = state.kind !== "idle" && state.path.startsWith(prefix);
    const kind = got === size ? "done" : active ? (failed ? "fail" : "now") : "wait";
    const badge = $(row, ".state");
    if (badge.dataset.kind !== kind) {
      badge.dataset.kind = kind;
      badge.className = `state ${kind}`;
      badge.replaceChildren(...(kind === "done" ? [icon("check")] : kind === "fail" ? [icon("alert")] : []));
    }
    const bar = $(row, ".bar");
    bar.hidden = kind !== "now" && kind !== "fail";
    bar.classList.toggle("error", kind === "fail");
    $(bar, "i").style.width = `${(got / size) * 100}%`;
    $(row, ".size").textContent = got > 0 && got < size ? `${gigabytes(got, 2)} of ${gigabytes(size, 2)} GB` : `${gigabytes(size, 2)} GB`;
  }
  // More digits while rounding would show an unfinished download as complete.
  let digits = 1;
  while (digits < 3 && have < total && gigabytes(have, digits) === gigabytes(total, digits)) digits++;
  const amount = `${gigabytes(have, digits)} of ${gigabytes(total, digits)} GB`;
  $(section, ".line strong").textContent = failed ? `Stopped at ${amount}` : amount;
  let note = "Starting";
  if (failed) note = state.kept ? "Nothing downloaded is lost" : "";
  else if (state.kind === "downloading") {
    const { already, speed } = state;
    const first = already > 0 ? `${gigabytes(already, 2)} GB was already here` : speed > 0 ? perSecond(speed) : "";
    note = [first, speed > 0 ? timeLeft((total - have) / speed) : "Starting"].filter(Boolean).join(" · ");
  }
  $(section, ".line span").textContent = note;
  const bar = $(section, ".total > .bar");
  bar.classList.toggle("error", failed);
  $(bar, "i").style.width = `${(have / total) * 100}%`;
  const error = $(section, ".error-text");
  error.hidden = !failed;
  error.textContent = failed ? state.message : "";
  $(section, ".hint").textContent = failed
    ? `Retry carries on from ${gigabytes(have, digits)} GB`
    : "You can close the app. It carries on next time.";
  $(section, ".retry").hidden = !failed;
}

/** Shows the setup screen until every model is in place, downloading the ones missing. */
async function setup() {
  const poll = async () => (await (await fetch("/api/setup")).json()) as Setup;
  const begin = () => fetch("/api/setup", { method: "POST" });
  let state = await poll();
  if (state.kind === "done") return;
  const section = $(document, ".setup");
  const retry = $(section, ".retry");
  $(document, ".terms").hidden = true;
  section.hidden = false;
  while (state.kind !== "done") {
    renderSetup(section, state);
    if (state.kind === "failed") {
      await new Promise((resolve) => (retry.onclick = resolve));
      await begin();
    } else {
      if (state.kind === "idle") await begin();
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    state = await poll();
  }
  section.hidden = true;
}

/** Scales the page with the window past 1440 × 900, up to 1.3 times. */
function fit() {
  const scale = Math.min(1.3, Math.max(1, Math.min(innerWidth / 1440, innerHeight / 900)));
  document.documentElement.style.setProperty("--zoom", scale.toFixed(3));
}

fit();
addEventListener("resize", fit);
applyTheme();
dark.addEventListener("change", applyTheme);
terms = (await (await fetch("/api/terms")).json()) as Terms;
if (terms.accepted) {
  settings = (await (await fetch("/api/settings")).json()) as Settings;
  await setup();
  startApp();
} else showTerms();
