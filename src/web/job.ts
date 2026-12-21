import type { Progress } from "../shared/api.ts";
import { paragraphsOf } from "../shared/text.ts";
import { $, clock, h, icon, iconButton, plural } from "./dom.ts";
import { Compare, Player } from "./player.ts";
import { Slot } from "./slot.ts";
import { claim, decode, drawBars, type Sound, soundOf, type Track } from "./sound.ts";
import { state } from "./state.ts";
import type { View } from "./views.ts";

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

type Run = { phase: "idle" } | { phase: "running"; controller: AbortController; started: number };

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

/** One view's form, its running job, its latest result and the results before it. */
export class Job {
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
    return this.kind === "speak" && state.settings.voice === "description" ? [] : this.slots;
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
      body.set("settings", JSON.stringify(state.settings));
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
    for (const job of state.jobs) job.render();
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
      for (const job of state.jobs) job.render();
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
      const tokens = getComputedStyle(document.documentElement);
      // The bundler may write 360ms as .36s.
      const time = tokens.getPropertyValue("--duration-slow").trim();
      el.animate([{ transform: `translateY(${shift}px)` }, { transform: "none" }], {
        duration: Number.parseFloat(time) * (time.endsWith("ms") ? 1 : 1000),
        easing: tokens.getPropertyValue("--ease-out").trim(),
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
      again.disabled = state.jobs.some((job) => job.running);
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
    const elsewhere = state.jobs.some((job) => job !== this && job.running);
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
    if (again) again.disabled = state.jobs.some((job) => job.running);
  }
}
