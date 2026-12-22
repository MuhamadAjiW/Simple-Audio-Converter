import type { Progress } from "../shared/api.ts";
import { clock, fail, h, icon, iconButton, plural, refocus } from "./dom.ts";
import { playButton } from "./player.ts";
import { drawBars } from "./sound.ts";
import type { View } from "./views.ts";
import { zip } from "./zip.ts";

/** A sound a batch made, as its WAV and its loudness, without the samples, so a long batch holds less. */
export type Saved = { name: string; wav: Blob; url: string; peaks: Float32Array; duration: number };

/** One recording or text in a batch, and how to make its sounds. */
export type Item = { name: string; from: string | null; detail: string; make: (signal: AbortSignal) => Promise<Saved[]> };

type Row = {
  item: Item;
  phase: "waiting" | "running" | "done" | "failed";
  message: string;
  tracks: Saved[];
  el: HTMLElement;
};

const words = {
  speak: { running: "Speaking", done: "Spoke", unit: "Part", zip: "speech.zip" },
  convert: { running: "Converting", done: "Converted", unit: "Piece", zip: "converted.zip" },
  clean: { running: "Cleaning", done: "Cleaned", unit: "Piece", zip: "cleaned.zip" },
};

const LANES = ["Original", "Speech", "Background"];

/** Several recordings or texts run one after another, each with its own row, and the files they made. */
export class Batch {
  readonly el: HTMLElement;
  private readonly rows: Row[];
  private readonly head = h("div", "result-head");
  private readonly steps = h("div", "steps");
  private readonly list = h("div", "rows");
  private readonly now = h("p", "now");
  private readonly foot = h("div", "batch-foot");
  private readonly title = h("strong");
  private readonly said = h("span", "hint");
  private readonly clock = h("span", "time");
  private readonly lanes: HTMLButtonElement[] = [];
  private readonly all = h("button", "button quiet");
  private readonly saveLabel = h("span");
  private readonly footHint = h("span", "hint");
  private zipping = false;
  private controller: AbortController | null = null;
  private active = false;
  private cancelled = false;
  private began = 0;
  private took = 0;
  /** Which of Clean's three sounds the rows play and download. */
  private lane = 1;
  private blocked = false;
  private stops = new Map<Row, () => void>();
  private packed: string | null = null;

  constructor(
    private readonly kind: View,
    items: Item[],
    /** Runs the rows that wait, when a failed one is tried again after the batch stopped. */
    private readonly wake: () => void,
  ) {
    this.rows = items.map((item) => ({ item, phase: "waiting", message: "", tracks: [], el: h("div") }));
    this.now.hidden = true;
    this.el = h("section", "card result batch rise", this.head, this.steps, this.list, this.now, this.foot);
    this.steps.replaceChildren(...this.rows.map(() => h("span")));
    for (const row of this.rows) this.paint(row);
    this.list.replaceChildren(...this.rows.map((row) => row.el));
    // The head and the foot are built once, so a progress update keeps focus and clicks.
    const tools = h("span", "tools");
    if (kind === "clean") {
      const group = h("div", "segments");
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", "Sound to play and download");
      LANES.forEach((label, index) => {
        const button = h("button", "", label);
        button.type = "button";
        button.onclick = () => {
          this.lane = index;
          for (const row of this.rows) if (row.phase === "done") this.paint(row);
          this.render();
        };
        this.lanes.push(button);
        group.append(button);
      });
      tools.append(group);
    }
    tools.append(this.clock);
    this.head.replaceChildren(this.title, this.said, tools);
    this.all.type = "button";
    this.all.append(icon("download"), this.saveLabel);
    this.all.onclick = () => void this.download();
    this.foot.replaceChildren(this.footHint, this.all);
    this.render();
  }

  /** Whether a row waits for a run, such as one tried again while the batch was stopping. */
  get waiting() {
    return Boolean(this.next());
  }

  get running() {
    return this.active;
  }

  /** Seconds spent running, over every run of the batch, retries included. */
  get elapsed() {
    return (this.took + (this.active ? performance.now() - this.began : 0)) / 1000;
  }

  /** The sound each finished row made that the earlier list keeps. */
  get made(): Saved[] {
    return this.rows.filter((row) => row.phase === "done").map((row) => row.tracks[this.kind === "clean" ? 1 : 0]!);
  }

  /** Runs every waiting row, one at a time, until none is left or the batch is cancelled. */
  async drain() {
    this.active = true;
    this.cancelled = false;
    this.began = performance.now();
    for (let row = this.next(); row && !this.cancelled; row = this.next()) {
      const controller = new AbortController();
      this.controller = controller;
      row.phase = "running";
      this.paint(row);
      this.render();
      try {
        row.tracks = await row.item.make(controller.signal);
        row.phase = "done";
      } catch (error) {
        row.phase = "failed";
        if (controller.signal.aborted) row.message = this.cancelled ? "Cancelled" : "Skipped";
        else row.message = error instanceof TypeError ? "The app is not running." : (error as Error).message;
      }
      this.controller = null;
      this.now.hidden = true;
      this.paint(row);
      this.render();
    }
    this.took += performance.now() - this.began;
    this.active = false;
    this.render();
  }

  private next() {
    return this.rows.find((row) => row.phase === "waiting");
  }

  cancel() {
    this.cancelled = true;
    for (const row of this.rows) {
      if (row.phase !== "waiting") continue;
      row.phase = "failed";
      row.message = "Cancelled";
      this.paint(row);
    }
    this.controller?.abort();
    this.render();
  }

  /** What the running row has done, from `/api/progress`. */
  progress(progress: Progress) {
    const row = this.rows.find((each) => each.phase === "running");
    if (!row || progress.steps === 0) return;
    const share = Math.max(0, Math.min(1, progress.done / progress.steps));
    const step = Math.min(progress.steps, Math.floor(progress.done) + 1);
    const state = row.el.querySelector(".state");
    if (state) state.textContent = `${words[this.kind].unit} ${step} of ${progress.steps}`;
    row.el.querySelector<HTMLElement>(".mini i")?.style.setProperty("width", `${share * 100}%`);
    this.fill(row, share);
    this.now.hidden = !progress.now;
    if (progress.now) this.now.replaceChildren("Now", h("q", "", progress.now));
    this.render();
  }

  /** Stops a retry while another page's job holds the app. */
  block(blocked: boolean) {
    this.blocked = blocked;
    for (const button of this.list.querySelectorAll<HTMLButtonElement>(".retry")) button.disabled = blocked;
  }

  stop() {
    for (const stop of this.stops.values()) stop();
  }

  /** Lets go of every file but those in `made`, which the earlier list keeps. */
  release() {
    const kept = new Set(this.made);
    for (const row of this.rows) for (const sound of row.tracks) if (!kept.has(sound)) URL.revokeObjectURL(sound.url);
    if (this.packed) URL.revokeObjectURL(this.packed);
    this.packed = null;
  }

  private fill(row: Row, share: number) {
    const step = this.steps.children[this.rows.indexOf(row)] as HTMLElement | undefined;
    step?.style.setProperty("--fill", `${share * 100}%`);
    step?.classList.toggle("fault", row.phase === "failed");
  }

  /** Draws a row for its phase. */
  private paint(row: Row) {
    this.stops.get(row)?.();
    this.stops.delete(row);
    const { item } = row;
    let el: HTMLElement;
    if (row.phase === "waiting") {
      const remove = iconButton("close", `Remove ${item.name}`);
      remove.onclick = () => {
        const index = this.rows.filter((each) => each.phase === "waiting").indexOf(row);
        this.rows.splice(this.rows.indexOf(row), 1);
        row.el.remove();
        this.steps.replaceChildren(...this.rows.map(() => h("span")));
        for (const each of this.rows) {
          if (each.phase === "waiting") this.paint(each);
          else this.fill(each, each.phase === "running" ? 0 : 1);
        }
        this.render();
        refocus(this.list, index);
      };
      const number = h("span", "number", String(this.rows.indexOf(row) + 1));
      el = h(
        "div",
        "row waiting",
        number,
        h("span", "name", item.name),
        h("span", "state", "Waiting"),
        h("span", "time detail", item.detail),
        remove,
      );
    } else if (row.phase === "running") {
      const skip = iconButton("close", `Skip ${item.name}`);
      skip.onclick = () => this.controller?.abort();
      const spinner = h("span", "spinner", icon("spinner"));
      el = h("div", "row current", spinner, h("span", "name", item.name), h("span", "state", "Starting"), h("div", "mini", h("i")), skip);
    } else if (row.phase === "failed") {
      const retry = iconButton("refresh", `Try ${item.name} again`);
      retry.classList.add("retry");
      retry.disabled = this.blocked;
      retry.onclick = () => {
        row.phase = "waiting";
        row.message = "";
        this.paint(row);
        this.fill(row, 0);
        this.render();
        if (!this.active) this.wake();
      };
      const badge = h("span", "badge", icon("warning"));
      el = h("div", "row fault", badge, h("span", "name", item.name), h("span", "why", row.message), retry);
      el.title = row.message;
    } else {
      const sound = row.tracks[Math.min(this.lane, row.tracks.length - 1)]!;
      const { button, stop } = playButton(sound.url, sound.name);
      this.stops.set(row, stop);
      const bars = h("div", "bars");
      const wave = h("div", "wave", bars);
      drawBars(wave, sound.peaks, [bars]);
      const download = h("a", "icon-button", icon("download"));
      download.href = sound.url;
      download.download = sound.name;
      download.setAttribute("aria-label", `Download ${sound.name}`);
      download.title = "Download";
      el = h("div", "row", button, h("span", "name", sound.name), wave, h("span", "time", clock(sound.duration)), download);
    }
    this.fill(row, row.phase === "done" || row.phase === "failed" ? 1 : 0);
    row.el.replaceWith(el);
    row.el = el;
  }

  private render() {
    const done = this.rows.filter((row) => row.phase === "done").length;
    const total = this.rows.length;
    const said = words[this.kind];
    this.lanes.forEach((button, index) => {
      button.classList.toggle("on", index === this.lane);
      button.setAttribute("aria-pressed", String(index === this.lane));
    });
    this.clock.hidden = !this.active;
    if (this.active) {
      this.clock.textContent = clock((this.took + performance.now() - this.began) / 1000);
      this.title.textContent = said.running;
      this.said.textContent = `${done} of ${total} done`;
    } else {
      this.title.textContent = done === total ? `${said.done} ${total}` : `${said.done} ${done} of ${total}`;
      this.said.textContent = done ? `made in ${took(this.took / 1000)}` : "";
    }
    this.saveLabel.textContent = !this.active ? "Download all" : done ? `Download ${done}` : "Download";
    this.all.disabled = done === 0 || this.zipping;
    this.footHint.textContent = this.active
      ? "Results stay until you close the app"
      : done === 0
        ? ""
        : this.kind === "clean"
          ? `Speech and background of ${plural(done, "file", "files")}`
          : "Each file, or all of them in one zip";
  }

  /** Saves every finished file in one zip; Clean's has the speech and the background of each. */
  private async download() {
    const finished = this.rows.filter((row) => row.phase === "done");
    const files = finished.flatMap((row) => (this.kind === "clean" ? row.tracks.slice(1) : row.tracks));
    this.zipping = true;
    this.render();
    try {
      const archive = await zip(files.map((sound) => ({ name: sound.name, blob: sound.wav })));
      if (this.packed) URL.revokeObjectURL(this.packed);
      this.packed = URL.createObjectURL(archive);
      // A link in the page, so Android's download hook sees the click.
      const link = h("a");
      link.href = this.packed;
      link.download = words[this.kind].zip;
      link.hidden = true;
      document.body.append(link);
      link.click();
      link.remove();
    } catch (error) {
      fail((error as Error).message);
    } finally {
      this.zipping = false;
      this.render();
    }
  }
}

function took(seconds: number) {
  return seconds < 120 ? `${Math.round(seconds)} s` : `${Math.round(seconds / 60)} min`;
}
