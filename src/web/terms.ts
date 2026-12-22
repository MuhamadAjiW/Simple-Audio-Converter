import { $, h } from "./dom.ts";
import { t, translated } from "./i18n/translate.ts";
import { state } from "./state.ts";
import { go, type View } from "./views.ts";

const section = $(document, ".terms");
const title = $(section, "h1");
const retitle = translated(title, () => {
  title.textContent = section.classList.contains("reading") ? t("License and notices") : t("Before you start");
});

/** Closes the app: its window, or the server behind this tab, saying so in `place`. */
export async function quit(place: HTMLElement = $(document, "main")) {
  const close = (window as unknown as { quitApp?: () => Promise<void> }).quitApp;
  if (close) return void close();
  await fetch("/api/quit", { method: "POST" }).catch(() => {});
  place.replaceChildren(h("h1", "", () => t("You can close this tab.")));
}

/** Fills the license screen, showing the license first. */
export function fillTerms() {
  const text = $(section, ".text");
  const tabs = [...section.querySelectorAll<HTMLButtonElement>(".segments button")];
  const pick = (which: "license" | "notice") => {
    text.textContent = state.terms[which];
    text.scrollTop = 0;
    for (const tab of tabs) {
      tab.classList.toggle("on", tab.dataset.text === which);
      tab.setAttribute("aria-selected", String(tab.dataset.text === which));
    }
  };
  for (const tab of tabs) tab.onclick = () => pick(tab.dataset.text as "license" | "notice");
  pick("license");
  return section;
}

/** The license and the notices again, from the help popup, with only a way back. */
export function readTerms() {
  const section = fillTerms();
  const view = [...document.querySelectorAll<HTMLElement>(".view")].find((each) => !each.hidden)?.dataset.view as View;
  for (const each of document.querySelectorAll<HTMLElement>(".view")) each.hidden = true;
  section.classList.add("reading");
  retitle();
  section.hidden = false;
  $(section, ".done").onclick = () => {
    section.classList.remove("reading");
    go(view);
  };
}
