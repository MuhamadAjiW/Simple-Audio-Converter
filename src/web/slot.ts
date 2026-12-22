import { writeWav } from "../shared/audio.ts";
import { fail, h, icon, iconButton } from "./dom.ts";
import { t, translated } from "./i18n/translate.ts";
import { Player } from "./player.ts";
import { type Recording, record } from "./recorder.ts";
import { decode, type Sound } from "./sound.ts";

type SlotState =
  | { phase: "empty" }
  | { phase: "decoding" }
  | { phase: "recording"; recording: Recording }
  | { phase: "ready"; sound: Sound; player: Player };

/** Where a sound comes in: a file, a drop or a recording, then its player. */
export class Slot {
  state: SlotState = { phase: "empty" };
  readonly name: string;

  constructor(
    private readonly el: HTMLElement,
    private readonly changed: () => void,
    private readonly options: { used?: number; rate?: number } = {},
  ) {
    this.name = el.dataset.name!;
    translated(el, () => this.render());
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
      const remove = iconButton("close", () => t("Remove"));
      remove.classList.add("remove");
      remove.onclick = () => this.set({ phase: "empty" });
      const player = new Player(sound, { used: this.options.used, extra: [remove] });
      player.onWindow = () => this.changed();
      this.set({ phase: "ready", sound, player });
    } catch {
      this.set({ phase: "empty" });
      fail(t("{name} has no sound this app can read.", { name }));
    }
  }

  private async record() {
    const recording = await record((blob) => void this.load(blob, t("Recording")));
    if (!recording) return;
    this.set({ phase: "recording", recording });
  }

  private render() {
    const right =
      this.state.phase === "ready"
        ? this.state.sound.name
        : this.state.phase === "recording"
          ? t("Recording…")
          : this.state.phase === "decoding"
            ? t("Reading…")
            : "";
    const label = h("div", "label", h("span", "", this.el.dataset.label!), h("span", "", right));
    if (this.state.phase === "ready") {
      this.el.replaceChildren(label, this.state.player.el);
      return;
    }
    if (this.state.phase === "recording") {
      this.el.replaceChildren(label, h("div", "player recording", ...this.state.recording.parts));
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
    const choose = h("button", "button", icon("upload"), t("Choose file"));
    choose.type = "button";
    choose.onclick = () => input.click();
    const record = h("button", "button", icon("microphone"), t("Record"));
    record.type = "button";
    record.onclick = () => void this.record();
    const drop = h("div", "drop", choose, record, h("span", "hint", t("or drop a file")), input);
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
