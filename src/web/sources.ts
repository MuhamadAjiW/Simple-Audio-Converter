import { clock, fail, h, icon, iconButton, refocus } from "./dom.ts";
import { plural, t, translated } from "./i18n/translate.ts";
import { Player, playButton } from "./player.ts";
import { type Recording, record } from "./recorder.ts";
import { decode, drawBars, type Sound } from "./sound.ts";
import { isZip, unzip, zipProblem } from "./zip.ts";

/** A recording in the list: the file it came from, and enough of it to show and play it. */
export type Entry = { name: string; from: string | null; blob: Blob; url: string; duration: number; peaks: Float32Array };

/** Where Convert and Clean take their recordings: one shows its player, several show as a list. */
export class Sources {
  readonly name: string;
  entries: Entry[] = [];
  /** The only entry, decoded, with its player. */
  private one: { sound: Sound; player: Player; controls: HTMLButtonElement[] } | null = null;
  /** Which file of how many is being read, while files are read. */
  private reading: { at: number; of: number } | null = null;
  private recording: Recording | null = null;
  private recordings = 0;
  private stops: (() => void)[] = [];

  constructor(
    private readonly el: HTMLElement,
    private readonly changed: () => void,
    private readonly rate?: number,
  ) {
    this.name = el.dataset.name!;
    el.ondragover = (event) => {
      event.preventDefault();
      this.target()?.classList.add("over");
    };
    el.ondragleave = (event) => {
      if (!el.contains(event.relatedTarget as Node | null)) this.target()?.classList.remove("over");
    };
    el.ondrop = (event) => {
      event.preventDefault();
      this.target()?.classList.remove("over");
      const files = [...(event.dataTransfer?.files ?? [])];
      if (files.length && !this.busy) void this.add(files);
    };
    // A list repaints its own text, so a change of language leaves its previews playing.
    translated(el, () => !el.classList.contains("queue") && this.render());
  }

  /** The sound to send when there is one recording. */
  get sound(): Sound | null {
    return this.entries.length === 1 ? (this.one?.sound ?? null) : null;
  }

  upload(): Blob | null {
    return this.sound?.wav ?? null;
  }

  private get busy() {
    return Boolean(this.reading || this.recording);
  }

  private target() {
    return this.el.querySelector(".drop, .add");
  }

  /** Reads each file, and each file inside a zip, into the list. */
  async add(files: File[]) {
    const queue: { name: string; from: string | null; blob: Blob }[] = [];
    const notes: string[] = [];
    for (const file of files) {
      if (!isZip(file)) {
        queue.push({ name: file.name, from: null, blob: file });
        continue;
      }
      try {
        for (const packed of await unzip(file)) queue.push({ ...packed, from: file.name });
      } catch (error) {
        notes.push(zipProblem(file.name, error));
      }
    }
    const skipped: string[] = [];
    let last: { entry: Entry; sound: Sound } | null = null;
    for (const [index, item] of queue.entries()) {
      this.reading = { at: index + 1, of: queue.length };
      this.render();
      try {
        const sound = await decode(item.blob, item.name, this.rate);
        const entry = { ...item, url: URL.createObjectURL(item.blob), duration: sound.duration, peaks: sound.peaks };
        if (last) URL.revokeObjectURL(last.sound.url);
        last = { entry, sound };
        this.entries.push(entry);
      } catch {
        skipped.push(item.name);
      }
    }
    this.reading = null;
    if (skipped.length === 1) notes.push(t("{name} has no sound this app can read.", { name: skipped[0]! }));
    else if (skipped.length) {
      notes.push(
        plural(skipped.length, "Skipped {count} file with no sound: {names}", "Skipped {count} files with no sound: {names}", {
          names: skipped.join(", "),
        }),
      );
    }
    // One notice for every file left out, so a later one doesn't hide an earlier one.
    if (notes.length) fail(notes.join(" "));
    const only = last && this.entries.length === 1 && last.entry === this.entries[0] ? last.sound : null;
    if (last && !only) URL.revokeObjectURL(last.sound.url);
    await this.settle(only);
  }

  private async remove(entry: Entry) {
    this.entries = this.entries.filter((each) => each !== entry);
    URL.revokeObjectURL(entry.url);
    await this.settle(null);
  }

  /** Decodes the only entry for its player, or lets the decoded one go when there are several. */
  private async settle(decoded: Sound | null) {
    const [only] = this.entries;
    if (this.entries.length !== 1) this.drop();
    else if (only && !this.one) {
      let sound = decoded;
      if (!sound) {
        this.reading = { at: 1, of: 1 };
        this.render();
        sound = await decode(only.blob, only.name, this.rate).catch(() => null);
        this.reading = null;
      }
      if (sound) {
        const player = new Player(sound);
        const input = this.picker();
        const more = iconButton("plus", () => t("Add files"));
        more.onclick = () => input.click();
        const mic = iconButton("microphone", () => t("Record"));
        mic.onclick = () => void this.record();
        const remove = iconButton("close", () => t("Remove"));
        remove.classList.add("remove");
        remove.onclick = async () => {
          await this.remove(this.entries[0]!);
          refocus(this.el, 0);
        };
        player.el.append(more, mic, remove, input);
        this.one = { sound, player, controls: [more, mic, remove] };
      }
    }
    this.render();
    this.changed();
  }

  private drop() {
    if (!this.one) return;
    this.one.player.stop();
    URL.revokeObjectURL(this.one.sound.url);
    this.one = null;
  }

  private async record() {
    const recording = await record((blob) => {
      this.recording = null;
      this.recordings++;
      const name = this.recordings === 1 ? t("Recording") : t("Recording {number}", { number: this.recordings });
      void this.add([new File([blob], name, { type: blob.type })]);
    });
    if (!recording) return;
    this.recording = recording;
    this.render();
  }

  private picker() {
    const input = h("input");
    input.type = "file";
    input.multiple = true;
    input.accept = "audio/*,video/*,.zip,application/zip";
    input.hidden = true;
    input.onchange = () => {
      const files = [...(input.files ?? [])];
      if (files.length) void this.add(files);
    };
    return input;
  }

  private buttons(drop: HTMLElement) {
    const input = this.picker();
    const choose = h("button", "button", icon("upload"), () => t("Choose files"));
    choose.type = "button";
    choose.onclick = () => input.click();
    const mic = h("button", "button", icon("microphone"), () => t("Record"));
    mic.type = "button";
    mic.onclick = () => void this.record();
    for (const button of [choose, mic]) button.disabled = this.busy;
    drop.append(
      choose,
      mic,
      h("span", "hint", () => t("or drop files or a zip")),
      input,
    );
    return drop;
  }

  private render() {
    for (const stop of this.stops.splice(0)) stop();
    const count = this.entries.length;
    const progress = () =>
      !this.reading
        ? ""
        : this.reading.of > 1
          ? t("Reading {at} of {total}…", { at: this.reading.at, total: this.reading.of })
          : t("Reading…");
    const reading = progress();
    const { label: one = "" } = this.el.dataset;
    if (count === 0) {
      const right = this.recording ? t("Recording…") : reading;
      const label = h("div", "label", h("span", "", one), h("span", "", right));
      const body = this.recording ? h("div", "player recording", ...this.recording.parts) : this.buttons(h("div", "drop"));
      this.el.classList.remove("queue");
      this.el.replaceChildren(label, body);
      return;
    }
    if (count === 1 && this.one && !this.recording) {
      for (const button of this.one.controls) button.disabled = this.busy;
      this.el.classList.remove("queue");
      this.el.replaceChildren(h("div", "label", h("span", "", one), h("span", "", reading || this.entries[0]!.name)), this.one.player.el);
      return;
    }
    const total = this.entries.reduce((sum, entry) => sum + entry.duration, 0);
    const summary = () =>
      [plural(count, "{count} file", "{count} files"), clock(total), this.recording ? t("Recording…") : progress()]
        .filter(Boolean)
        .join(" · ");
    const rows = h("div", "rows", ...this.entries.map((entry) => this.row(entry)));
    const tail = this.recording ? h("div", "add recording", ...this.recording.parts) : this.buttons(h("div", "add"));
    this.el.classList.add("queue");
    this.el.replaceChildren(
      h(
        "div",
        "label",
        h("span", "", () => this.el.dataset.many ?? ""),
        h("span", "", summary),
      ),
      rows,
      tail,
    );
  }

  private row(entry: Entry) {
    const { button, stop } = playButton(entry.url, entry.name);
    this.stops.push(stop);
    const bars = h("div", "bars");
    const wave = h("div", "wave", bars);
    drawBars(wave, entry.peaks, [bars]);
    const remove = iconButton("close", () => t("Remove {name}", { name: entry.name }));
    remove.classList.add("remove");
    remove.onclick = async () => {
      const index = this.entries.indexOf(entry);
      await this.remove(entry);
      refocus(this.el, index);
    };
    // A render while recording would drop the recorder's Stop button.
    remove.disabled = this.busy;
    const from = entry.from ? [h("span", "from", entry.from)] : [];
    return h("div", "row", button, h("span", "name", entry.name), ...from, wave, h("span", "time", clock(entry.duration)), remove);
  }
}
