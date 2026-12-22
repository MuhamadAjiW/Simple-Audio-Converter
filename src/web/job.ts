import type { Progress } from "../shared/api.ts";
import { paragraphsOf } from "../shared/text.ts";
import { Batch, type Item, type Saved, stepOf } from "./batch.ts";
import { $, clock, h, icon, iconButton, named } from "./dom.ts";
import { plural, t, translated } from "./i18n/translate.ts";
import { Compare, Player, playButton } from "./player.ts";
import { Slot } from "./slot.ts";
import { decode, drawBars, type Sound, soundOf, type Track } from "./sound.ts";
import { Sources } from "./sources.ts";
import { state } from "./state.ts";
import { Texts, title as textTitle } from "./texts.ts";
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

type Run =
  | { phase: "idle" }
  | { phase: "running"; controller: AbortController; started: number }
  | { phase: "batch"; batch: Batch; started: number };

/** A sound without its samples, which a result keeps once it no longer draws or mixes them. */
const saved = ({ name, wav, url, peaks, duration }: Sound): Saved => ({ name, wav, url, peaks, duration });

const stem = (name: string) => name.replace(/\.[^.]+$/, "") || "recording";

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

/** One view's form, its running job, its latest result and the results before it. */
export class Job {
  private run: Run = { phase: "idle" };
  private readonly slots: (Slot | Sources)[];
  private readonly text: HTMLTextAreaElement | null;
  private readonly texts: Texts | null;
  private readonly button: HTMLButtonElement;
  private readonly outcome: HTMLElement;
  private readonly device: HTMLElement;
  private readonly earlier: HTMLElement;
  private readonly rail: HTMLElement;
  private current: { take: Take; stop: () => void } | null = null;
  private batch: Batch | null = null;
  private made = 0;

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
    const rate = kind === "clean" ? CLEAN_RATE : undefined;
    this.slots = [...form.querySelectorAll<HTMLElement>(".slot")].map((el) =>
      el.dataset.many
        ? new Sources(el, () => this.render(), rate)
        : new Slot(el, () => this.render(), { used: el.dataset.name === "voice" ? VOICE_SECONDS : undefined, rate }),
    );
    this.texts = this.text ? new Texts($(form, ".editor"), this.text, $(form, ".add-texts"), () => this.render()) : null;
    form.oninput = () => {
      this.texts?.render();
      this.render();
    };
    form.onsubmit = (event) => {
      event.preventDefault();
      if (this.run.phase === "running") this.run.controller.abort();
      else if (this.run.phase === "batch") this.run.batch.cancel();
      else if (this.count > 1) {
        this.texts?.commit();
        this.startBatch();
      } else {
        const inputs = this.inputs();
        if (inputs) void this.start(inputs);
      }
    };
    translated(view, () => this.render());
  }

  get running() {
    return this.run.phase !== "idle";
  }

  /** How many files this job makes: one per text or recording in a list. */
  private get count(): number {
    if (this.texts?.listed) return this.texts.count;
    const sources = this.slots.find((slot) => slot instanceof Sources);
    return Math.max(1, sources?.entries.length ?? 0);
  }

  /** The slots this job sends: Speak with a voice made from a description sends none. */
  private get needed(): (Slot | Sources)[] {
    return this.kind === "speak" && state.settings.voice === "description" ? [] : this.slots;
  }

  /** Whether every input has something in it. */
  private complete(): boolean {
    const text = !this.text || this.texts?.listed || Boolean(this.text.value.trim());
    return text && this.needed.every((slot) => slot.sound || (slot instanceof Sources && slot.entries.length > 1));
  }

  private inputs(): FormData | null {
    const body = new FormData();
    if (this.text) {
      const text = this.texts?.listed ? (this.texts.entries[0]?.text ?? "") : this.text.value;
      if (!text.trim()) return null;
      body.set("text", text);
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
    this.retireBatch();
    const controller = new AbortController();
    const started = performance.now();
    const source = this.slots.find((slot) => slot.name === "source")?.sound;
    // The take keeps its own address to the original, which outlives the slot's.
    const original = source ? { ...source, url: URL.createObjectURL(source.wav) } : undefined;
    this.run = { phase: "running", controller, started };
    const card = this.runningCard();
    this.settle(() => this.outcome.replaceChildren(card.el));
    for (const job of state.jobs) job.render();
    const poll = this.poll((progress) => {
      if (this.run.phase === "running") card.update(progress);
    });
    try {
      const { blob, marks, device } = await this.post(inputs, controller.signal);
      this.made++;
      const seconds = (performance.now() - started) / 1000;
      if (this.kind === "clean" && original) {
        const title = original.name.replace(/\.[^.]+$/, "") || "recording";
        const speech = await decode(blob, `${title}-speech.wav`, original.rate);
        const background = soundOf(
          original.samples.map((value, at) => value - (speech.samples[at] ?? 0)),
          original.rate,
          `${title}-background.wav`,
        );
        const tracks = [
          { label: () => t("Original"), sound: { ...original, name: `${title}.wav` } },
          { label: () => t("Speech"), sound: speech },
          { label: () => t("Background"), sound: background },
        ];
        this.show({ title, sound: speech, device, seconds, marks, tracks, inputs });
        return;
      }
      const base = this.kind === "speak" ? "speech" : "converted";
      const name = this.made === 1 ? `${base}.wav` : `${base}-${this.made}.wav`;
      const sound = await decode(blob, name);
      const tracks = original && [
        { label: () => t("Original"), sound: original },
        { label: () => t("Converted"), sound },
      ];
      this.show({ title: name, sound, device, seconds, marks, tracks, inputs });
    } catch (error) {
      if (controller.signal.aborted) this.settle(() => this.outcome.replaceChildren());
      else {
        const failed = h("pre", "card failed rise");
        translated(failed, () => {
          failed.textContent = error instanceof TypeError ? t("The app is not running.") : (error as Error).message;
        });
        this.outcome.replaceChildren(failed);
      }
      if (this.current) this.restore();
    } finally {
      clearInterval(poll);
      this.run = { phase: "idle" };
      for (const job of state.jobs) job.render();
    }
  }

  /** Sends one job and waits for the sound it made. */
  private async post(inputs: FormData, signal: AbortSignal) {
    const response = await fetch(`/api/${this.kind}`, { method: "POST", body: inputs, signal });
    if (!response.ok) throw new Error((await response.text()) || t("Failed with status {status}", { status: response.status }));
    const marks = (response.headers.get("x-marks") ?? "").split(",").filter(Boolean).map(Number);
    const device = decodeURIComponent(response.headers.get("x-device") ?? "");
    return { blob: await response.blob(), marks, device };
  }

  /** Waits for the app to finish stopping a job that was skipped or cancelled, which it refuses to overlap. */
  private async idle(signal: AbortSignal) {
    for (let tries = 0; tries < 120 && !signal.aborted; tries++) {
      const progress = (await (await fetch("/api/progress", { signal })).json()) as Progress | null;
      if (!progress) return;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  /** Asks the app what the job has done, four times a second, until the returned timer is cleared. */
  private poll(update: (progress: Progress) => void) {
    return window.setInterval(async () => {
      this.render();
      try {
        const progress = (await (await fetch("/api/progress")).json()) as Progress | null;
        if (progress) update(progress);
      } catch {}
    }, 250);
  }

  private startBatch() {
    const items = this.items();
    if (!items.length) return;
    this.retireBatch();
    if (this.current) {
      this.current.stop();
      this.addEarlier(this.current.take.sound);
      this.current = null;
    }
    const batch: Batch = new Batch(this.kind, items, () => void this.drive(batch));
    this.batch = batch;
    this.settle(() => this.outcome.replaceChildren(batch.el));
    void this.drive(batch);
  }

  /** Runs the batch's waiting rows while it holds the app. */
  private async drive(batch: Batch) {
    if (this.run.phase !== "idle" || state.jobs.some((job) => job.running)) return;
    this.run = { phase: "batch", batch, started: performance.now() };
    for (const job of state.jobs) job.render();
    const poll = this.poll((progress) => {
      this.showDevice(progress.device);
      batch.progress(progress);
    });
    try {
      await batch.drain();
    } finally {
      clearInterval(poll);
      this.run = { phase: "idle" };
      for (const job of state.jobs) job.render();
    }
    // A row tried again while Cancel all was stopping the batch runs now.
    if (this.batch === batch && batch.waiting) void this.drive(batch);
  }

  /** One item per text or recording, each sent with the voice and the settings as they are now. */
  private items(): Item[] {
    const names = new Set<string>();
    // Two files of one name in a batch would overwrite each other in its zip.
    const unique = (name: string) => {
      let candidate = name;
      for (let n = 2; names.has(candidate); n++) candidate = name.replace(/(\.[^.]+)$/, `-${n}$1`);
      names.add(candidate);
      return candidate;
    };
    const voice = this.needed.find((slot) => slot.name === "voice")?.upload() ?? null;
    if (this.texts?.listed) {
      const settings = JSON.stringify(state.settings);
      return this.texts.entries.map((entry) => ({
        name: () => textTitle(entry),
        from: entry.from,
        detail: () => plural(paragraphsOf(entry.text).length, "{count} paragraph", "{count} paragraphs"),
        make: async (signal) => {
          const body = new FormData();
          body.set("text", entry.text);
          body.set("settings", settings);
          if (voice) body.set("voice", voice, "voice.wav");
          await this.idle(signal);
          const { blob } = await this.post(body, signal);
          const title = entry.typed ? (entry.typed === 1 ? "typed-text" : `typed-text-${entry.typed}`) : stem(entry.name);
          return [saved(await decode(blob, unique(`${title}.wav`)))];
        },
      }));
    }
    const sources = this.slots.find((slot) => slot instanceof Sources);
    return (sources?.entries ?? []).map((entry) => ({
      name: () => entry.name,
      from: entry.from,
      detail: () => clock(entry.duration),
      make: async (signal) => {
        const title = stem(entry.name);
        const original = await decode(entry.blob, `${title}.wav`, this.kind === "clean" ? CLEAN_RATE : undefined);
        const body = new FormData();
        body.set("source", original.wav, "source.wav");
        if (voice) body.set("voice", voice, "voice.wav");
        try {
          await this.idle(signal);
          const { blob } = await this.post(body, signal);
          if (this.kind === "convert") return [saved(await decode(blob, unique(`${title}-converted.wav`)))];
          const speech = await decode(blob, unique(`${title}-speech.wav`), original.rate);
          const background = soundOf(
            original.samples.map((value, at) => value - (speech.samples[at] ?? 0)),
            original.rate,
            unique(`${title}-background.wav`),
          );
          return [saved({ ...original, name: unique(`${title}.wav`) }), saved(speech), saved(background)];
        } catch (error) {
          URL.revokeObjectURL(original.url);
          throw error;
        } finally {
          if (this.kind === "convert") URL.revokeObjectURL(original.url);
        }
      },
    }));
  }

  /** Moves a finished batch's files to the earlier list. */
  private retireBatch() {
    if (!this.batch) return;
    this.batch.stop();
    this.batch.release();
    // Earlier puts each file on top, so the batch goes in last first to read in its own order.
    for (const sound of [...this.batch.made].reverse()) this.addEarlier(sound);
    this.batch = null;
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
    const quote = h("q");
    const now = h("p", "now", () => t("Now"), quote);
    now.hidden = true;
    const title = () => ({ speak: t("Speaking"), convert: t("Converting"), clean: t("Cleaning") })[this.kind];
    const el = h(
      "section",
      "card result waiting rise",
      h("div", "result-head", h("strong", "", title), h("span", "tools", status)),
      h("div", "player", toggle, wave, time),
      steps,
      now,
    );
    let last: Progress | null = null;
    const label = translated(status, () => {
      if (!last?.steps) return;
      const step = Math.min(last.steps, Math.floor(last.done) + 1);
      status.textContent = stepOf(this.kind, step, last.steps);
    });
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
        last = progress;
        label();
        now.hidden = !progress.now;
        if (progress.now) quote.textContent = progress.now;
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
    if (this.current) this.addEarlier(this.current.take.sound);
    this.current = null;
    this.present(take);
  }

  /** Brings the latest result back after a failed or cancelled job. */
  private restore() {
    if (this.current) this.present(this.current.take);
  }

  private present(take: Take) {
    this.showDevice(take.device || null);
    const download = h("a", "button quiet", icon("download"), () => t("Download"));
    download.href = take.sound.url;
    download.download = take.sound.name;
    const original = take.tracks?.[0]?.sound;
    const duration = clock(take.sound.duration);
    const length = () =>
      this.kind === "convert" && original && Math.abs(original.duration - take.sound.duration) < 0.1
        ? t("{duration} · same length", { duration })
        : t("{duration} · made in {seconds} s", { duration, seconds: Math.round(take.seconds) });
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
      const again = iconButton("refresh", () => t("Speak again"));
      again.classList.add("again");
      again.disabled = state.jobs.some((job) => job.running);
      again.onclick = () => void this.start(take.inputs);
      tools.append(again, download);
      body = player.el;
      stop = () => player.stop();
    }
    const card = h(
      "section",
      `card result rise${take.marks.length ? " with-marks" : ""}`,
      h("div", "result-head", h("strong", "", take.title), h("span", "hint", length), tools),
      body,
    );
    this.outcome.replaceChildren(card);
    this.current = { take, stop };
  }

  private addEarlier(sound: Saved) {
    const { button } = playButton(sound.url, sound.name);
    const bars = h("div", "bars");
    const wave = h("div", "wave", bars);
    drawBars(wave, sound.peaks, [bars]);
    const download = h("a", "icon-button", icon("download"));
    download.href = sound.url;
    download.download = sound.name;
    translated(download, () => named(download, t("Download {name}", { name: sound.name }), t("Download")));
    const row = h("div", "row rise", button, h("span", "name", sound.name), wave, h("span", "time", clock(sound.duration)), download);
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
      $(counts, ".chars").textContent = plural(this.text.value.trim().length, "{count} character", "{count} characters");
      $(counts, ".parts").textContent =
        `${plural(paragraphs.length, "{count} paragraph", "{count} paragraphs")} · ${plural(parts, "{count} part", "{count} parts")}`;
    }
    const slot = this.needed.find((each) => each.name === "voice");
    const count = this.count;
    if (this.kind === "speak") $(this.view, '.slot[data-name="voice"]').hidden = !slot;
    $(this.view, ".actions .hint").textContent =
      this.kind === "convert"
        ? count > 1
          ? t("Each recording in the same voice")
          : t("Keeps the words and timing, changes the voice")
        : this.kind === "clean"
          ? t("Splits speech from everything else")
          : slot instanceof Slot && slot.sound && slot.sound.duration > VOICE_SECONDS
            ? t("Uses {seconds} s of the voice, from {time}", { seconds: VOICE_SECONDS, time: clock(slot.start) })
            : this.texts?.listed
              ? t("Each text becomes its own file")
              : "";
    if (this.run.phase !== "idle") {
      // A batch counts every run of it, as its card's clock does.
      const seconds = Math.floor(this.run.phase === "batch" ? this.run.batch.elapsed : (performance.now() - this.run.started) / 1000);
      const label = this.run.phase === "batch" ? t("Cancel all · {seconds} s", { seconds }) : t("Cancel · {seconds} s", { seconds });
      this.button.replaceChildren(icon("stop"), label);
      this.button.classList.add("cancel");
      this.button.disabled = false;
    } else {
      this.button.replaceChildren(verb(this.kind, count));
      this.button.classList.remove("cancel");
      this.button.disabled = elsewhere || !this.complete();
    }
    this.batch?.block(elsewhere);
    const again = this.outcome.querySelector<HTMLButtonElement>(".again");
    if (again) again.disabled = state.jobs.some((job) => job.running);
  }
}

/** The run button's label, with how many files it makes when more than one. */
function verb(kind: View, count: number) {
  if (count > 1)
    return { speak: t("Speak {count}", { count }), convert: t("Convert {count}", { count }), clean: t("Clean {count}", { count }) }[kind];
  return { speak: t("Speak"), convert: t("Convert"), clean: t("Clean") }[kind];
}
