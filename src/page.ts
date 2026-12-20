import { writeWav } from "./audio.ts";

type Sound =
  | { phase: "empty" }
  | { phase: "decoding" }
  | { phase: "recording"; recorder: MediaRecorder; started: number }
  | { phase: "ready"; wav: Blob; url: string };

type Run = { phase: "idle" } | { phase: "running"; controller: AbortController; started: number };

const $ = <T extends Element>(root: ParentNode, selector: string) => root.querySelector(selector) as T;

/** Decodes any sound the browser can play, mixes it to mono and encodes it as 16-bit WAV. */
async function toWav(blob: Blob): Promise<Blob> {
  const context = new AudioContext();
  try {
    const buffer = await context.decodeAudioData(await blob.arrayBuffer());
    const samples = new Float32Array(buffer.length);
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const data = buffer.getChannelData(channel);
      for (let i = 0; i < data.length; i++) samples[i]! += data[i]! / buffer.numberOfChannels;
    }
    return new Blob([writeWav({ rate: buffer.sampleRate, samples })], { type: "audio/wav" });
  } finally {
    void context.close();
  }
}

const panels: Panel[] = [];

const seconds = (since: number) => `${Math.floor((performance.now() - since) / 1000)} s`;

class SoundInput {
  state: Sound = { phase: "empty" };
  readonly name: string;
  private readonly el: HTMLElement;

  constructor(
    el: HTMLElement,
    private readonly changed: () => void,
    private readonly fail: (message: string) => void,
  ) {
    this.el = el;
    this.name = el.dataset.name!;
    el.append(($<HTMLTemplateElement>(document, "#sound")).content.cloneNode(true));
    $(el, ".label").textContent = el.dataset.label!;
    const input = $<HTMLInputElement>(el, "input");
    $<HTMLButtonElement>(el, ".pick").onclick = () => input.click();
    input.onchange = () => {
      const file = input.files?.[0];
      input.value = "";
      if (file) void this.load(file);
    };
    $<HTMLButtonElement>(el, ".record").onclick = () => void this.record();
    $<HTMLButtonElement>(el, ".stop").onclick = () => {
      if (this.state.phase === "recording") this.state.recorder.stop();
    };
    $<HTMLButtonElement>(el, ".clear").onclick = () => this.set({ phase: "empty" });
    this.render();
  }

  private set(state: Sound) {
    if (this.state.phase === "ready") URL.revokeObjectURL(this.state.url);
    this.state = state;
    this.render();
    this.changed();
  }

  private async load(blob: Blob) {
    this.set({ phase: "decoding" });
    try {
      const wav = await toWav(blob);
      this.set({ phase: "ready", wav, url: URL.createObjectURL(wav) });
    } catch {
      this.set({ phase: "empty" });
      this.fail("That file has no sound the browser can read.");
    }
  }

  private async record() {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      this.fail("The microphone is not available.");
      return;
    }
    const recorder = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => chunks.push(event.data);
    recorder.onstop = () => {
      for (const track of stream.getTracks()) track.stop();
      void this.load(new Blob(chunks, { type: recorder.mimeType }));
    };
    recorder.start();
    this.set({ phase: "recording", recorder, started: performance.now() });
  }

  render() {
    const { phase } = this.state;
    $<HTMLElement>(this.el, ".empty").hidden = phase !== "empty" && phase !== "decoding";
    for (const button of this.el.querySelectorAll<HTMLButtonElement>(".empty button")) {
      button.disabled = phase === "decoding";
    }
    $<HTMLElement>(this.el, ".recording").hidden = phase !== "recording";
    $<HTMLElement>(this.el, ".ready").hidden = phase !== "ready";
    if (this.state.phase === "recording") {
      $(this.el, ".stop").textContent = `Stop · ${seconds(this.state.started)}`;
    }
    if (this.state.phase === "ready") {
      const audio = $<HTMLAudioElement>(this.el, ".ready audio");
      if (audio.src !== this.state.url) audio.src = this.state.url;
    }
  }
}

class Panel {
  private state: Run = { phase: "idle" };
  private readonly sounds: SoundInput[];
  private readonly button: HTMLButtonElement;
  private readonly error: HTMLElement;
  private readonly result: HTMLElement;
  private resultUrl = "";

  constructor(private readonly form: HTMLFormElement) {
    this.button = $(form, ".run");
    this.error = $(form, ".error");
    this.result = $(form, ".result");
    this.sounds = [...form.querySelectorAll<HTMLElement>(".sound")].map(
      (el) =>
        new SoundInput(
          el,
          () => this.render(),
          (message) => this.showError(message),
        ),
    );
    form.oninput = () => this.render();
    form.onsubmit = (event) => {
      event.preventDefault();
      if (this.state.phase === "running") this.state.controller.abort();
      else void this.start();
    };
    this.render();
  }

  get running() {
    return this.state.phase === "running";
  }

  private ready() {
    if (panels.some((panel) => panel !== this && panel.running)) return false;
    const text = this.form.elements.namedItem("text") as HTMLTextAreaElement | null;
    return (!text || text.value.trim() !== "") && this.sounds.every((sound) => sound.state.phase === "ready");
  }

  private showError(message: string) {
    this.error.textContent = message;
    this.error.hidden = false;
  }

  private async start() {
    const body = new FormData();
    const text = this.form.elements.namedItem("text") as HTMLTextAreaElement | null;
    if (text) body.set("text", text.value);
    for (const sound of this.sounds) {
      if (sound.state.phase !== "ready") return;
      body.set(sound.name, sound.state.wav, `${sound.name}.wav`);
    }
    const controller = new AbortController();
    this.state = { phase: "running", controller, started: performance.now() };
    this.error.hidden = true;
    this.result.hidden = true;
    for (const panel of panels) panel.render();
    try {
      const response = await fetch(`/api/${this.form.dataset.job}`, {
        method: "POST",
        body,
        signal: controller.signal,
      });
      if (!response.ok) throw new Error((await response.text()) || `Failed with status ${response.status}`);
      URL.revokeObjectURL(this.resultUrl);
      this.resultUrl = URL.createObjectURL(await response.blob());
      $<HTMLAudioElement>(this.result, "audio").src = this.resultUrl;
      $<HTMLAnchorElement>(this.result, "a").href = this.resultUrl;
      this.result.hidden = false;
    } catch (error) {
      if (!controller.signal.aborted) {
        this.showError(error instanceof TypeError ? "The app is not running." : (error as Error).message);
      }
    } finally {
      this.state = { phase: "idle" };
      for (const panel of panels) panel.render();
    }
  }

  render() {
    for (const sound of this.sounds) sound.render();
    if (this.state.phase === "running") {
      this.button.textContent = `Cancel · ${seconds(this.state.started)}`;
      this.button.classList.add("cancel");
      this.button.disabled = false;
    } else {
      this.button.textContent = this.button.dataset.label!;
      this.button.classList.remove("cancel");
      this.button.disabled = !this.ready();
    }
  }
}

for (const form of document.querySelectorAll<HTMLFormElement>("form.panel")) panels.push(new Panel(form));
setInterval(() => {
  for (const panel of panels) panel.render();
}, 250);
