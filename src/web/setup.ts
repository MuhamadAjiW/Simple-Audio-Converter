import type { Setup } from "../shared/api.ts";
import { $, h, icon } from "./dom.ts";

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
export async function setup() {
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
