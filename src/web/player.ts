import { clock, h, icon, named } from "./dom.ts";
import { t, translated } from "./i18n/translate.ts";
import { claim, drawBars, type Sound, type Track } from "./sound.ts";

/** A sound's player: the toggle, its waveform as the position slider, the time, and optional marks. */
export class Player {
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
    const toggled = translated(this.toggle, () => this.toggle.setAttribute("aria-label", this.audio.paused ? t("Play") : t("Pause")));
    const bars = h("div", "bars");
    const played = h("div", "bars played");
    this.seek = h("input", "seek");
    this.seek.type = "range";
    this.seek.min = "0";
    this.seek.max = String(sound.duration);
    this.seek.step = "any";
    this.seek.value = "0";
    translated(this.seek, () => this.seek.setAttribute("aria-label", t("Position in {name}", { name: sound.name })));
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
      toggled();
      this.loop();
    };
    this.audio.onpause = () => {
      this.toggle.replaceChildren(icon("play", true));
      toggled();
    };
  }

  /** Where the window of the sound that is used starts, in seconds. */
  get start() {
    return this.from;
  }

  /** The box over the part of the sound that is used, which drags along the waveform. */
  private windowBox(span: number) {
    const duration = this.sound.duration;
    const box = h(
      "div",
      "used",
      h("b", "", () => t("{seconds} s", { seconds: span })),
    );
    box.style.width = `calc(${(span / duration) * 100}% + 8px)`;
    box.tabIndex = 0;
    box.setAttribute("role", "slider");
    box.setAttribute("aria-valuemin", "0");
    box.setAttribute("aria-valuemax", String(Math.floor(duration - span)));
    const label = translated(box, () => {
      box.setAttribute("aria-label", t("The {seconds} s of {name} that is used", { seconds: span, name: this.sound.name }));
      box.setAttribute("aria-valuetext", t("From {time}", { time: clock(this.from) }));
    });
    const place = (at: number) => {
      this.from = Math.max(0, Math.min(duration - span, at));
      box.style.left = `calc(${(this.from / duration) * 100}% - 4px)`;
      box.setAttribute("aria-valuenow", String(Math.round(this.from)));
      label();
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
export class Compare {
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
    translated(this.toggle, () => this.toggle.setAttribute("aria-label", t("Play")));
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
    translated(this.seek, () => this.seek.setAttribute("aria-label", t("Position")));
    const playhead = h("div", "playhead");
    lanes.append(playhead, this.seek);
    this.time = h("span", "time", clock(this.duration));
    const names = options.labelled ? [h("div", "lane-names", ...tracks.map(({ label }) => h("small", "", label)))] : [];
    this.el = h("div", "player big", this.toggle, ...names, lanes, this.time);

    this.switcher = h("div", "segments");
    this.switcher.setAttribute("role", "group");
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
    for (const [at, button] of [...this.switcher.children].entries()) {
      button.classList.toggle("on", at === index);
      button.setAttribute("aria-pressed", String(at === index));
    }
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

/** A row's play button: it plays one sound, and stops any other. */
export function playButton(url: string, name: string): { button: HTMLButtonElement; stop: () => void } {
  const audio = new Audio(url);
  audio.preload = "none";
  const button = h("button", "icon-button play", icon("play", true));
  button.type = "button";
  const label = translated(button, () => named(button, audio.paused ? t("Play {name}", { name }) : t("Pause {name}", { name }), t("Play")));
  button.onclick = () => {
    if (audio.paused) {
      claim(audio);
      void audio.play();
    } else audio.pause();
  };
  audio.onplay = () => {
    button.replaceChildren(icon("pause", true));
    label();
  };
  audio.onpause = () => {
    button.replaceChildren(icon("play", true));
    label();
  };
  return { button, stop: () => audio.pause() };
}
