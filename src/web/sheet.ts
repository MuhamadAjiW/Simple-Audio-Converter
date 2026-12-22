import { defaults, MAX_SEED, ranges, type Settings } from "../shared/settings.ts";
import { $, fail } from "./dom.ts";
import { plural, t, translated } from "./i18n/translate.ts";
import { state } from "./state.ts";

let saveTimer = 0;

function change(patch: Partial<Settings>) {
  state.settings = { ...state.settings, ...patch };
  renderSheet();
  for (const job of state.jobs) job.render();
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(async () => {
    const response = await fetch("/api/settings", { method: "PUT", body: JSON.stringify(state.settings) }).catch(() => null);
    if (!response?.ok) fail(t("The settings could not be saved."));
  }, 300);
}

const sheet = $(document, ".sheet");
const gear = $<HTMLButtonElement>(document, ".gear");
const labels: Record<keyof typeof ranges, (value: number) => string> = {
  guidance: (value) => value.toFixed(1),
  steps: (value) => plural(value, "{count} step", "{count} steps"),
  pause: (value) => t("{seconds} s", { seconds: value.toFixed(1) }),
};

export function openSheet(open: boolean) {
  sheet.hidden = !open;
  gear.setAttribute("aria-expanded", String(open));
  gear.classList.toggle("on", open);
}

/** Shows the settings, leaving alone the field being typed in. */
function renderSheet() {
  for (const input of sheet.querySelectorAll<HTMLInputElement>("input[data-key]")) {
    const key = input.dataset.key as keyof Settings;
    if (input !== document.activeElement || input.type === "range") input.value = String(state.settings[key]);
    const label = input.closest(".field")?.querySelector("b");
    if (label && key in labels) label.textContent = labels[key as keyof typeof ranges](Number(state.settings[key]));
  }
  for (const group of sheet.querySelectorAll<HTMLElement>(".segments[data-key]")) {
    const value = state.settings[group.dataset.key as keyof Settings];
    for (const button of group.querySelectorAll<HTMLElement>("button")) {
      button.classList.toggle("on", button.dataset.value === value);
      button.setAttribute("aria-pressed", String(button.dataset.value === value));
    }
  }
  const description = $<HTMLInputElement>(document, 'input[name="description"]');
  if (description !== document.activeElement) description.value = state.settings.description;
}

export function setupSheet() {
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
  translated(sheet, renderSheet);
}
