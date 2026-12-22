import type { Terms } from "../shared/api.ts";
import type { Settings } from "../shared/settings.ts";
import { $, fail } from "./dom.ts";
import { setupHelp } from "./help.ts";
import { t } from "./i18n/translate.ts";
import { Job } from "./job.ts";
import { setupLanguage } from "./language.ts";
import { setup } from "./setup.ts";
import { setupSheet } from "./sheet.ts";
import { state } from "./state.ts";
import { fillTerms, quit } from "./terms.ts";
import { go, type View, views } from "./views.ts";

const dark = matchMedia("(prefers-color-scheme: dark)");
function applyTheme() {
  const chosen = localStorage.getItem("theme");
  const root = document.documentElement;
  if (chosen === "light" || chosen === "dark") root.dataset.theme = chosen;
  else delete root.dataset.theme;
  root.classList.toggle("dark", chosen ? chosen === "dark" : dark.matches);
}

function startApp() {
  $(document, ".terms").hidden = true;
  $(document, ".rail").hidden = false;
  for (const view of document.querySelectorAll<HTMLElement>(".view")) {
    state.jobs.push(new Job(view, view.dataset.view as View));
  }
  for (const button of document.querySelectorAll<HTMLElement>(".rail [data-go]")) {
    button.onclick = () => go(button.dataset.go as View);
  }
  $(document, ".rail .theme").onclick = () => {
    localStorage.setItem("theme", document.documentElement.classList.contains("dark") ? "light" : "dark");
    applyTheme();
  };
  const last = localStorage.getItem("view") as View;
  go(views.includes(last) ? last : "speak");
  setupSheet();
  setupHelp();
}

/** The license and the notices, once, before anything else. */
function showTerms() {
  const section = fillTerms();
  $(section, ".accept:not(.done)").onclick = async () => {
    const response = await fetch("/api/terms", { method: "POST" });
    if (!response.ok) return fail(t("The choice could not be saved."));
    await setup();
    startApp();
  };
  $(section, ".decline").onclick = () => void quit(section);
  section.hidden = false;
}

/** Scales the page with the window past 1440 × 900, up to 1.3 times. */
function fit() {
  const scale = Math.min(1.3, Math.max(1, Math.min(innerWidth / 1440, innerHeight / 900)));
  document.documentElement.style.setProperty("--zoom", scale.toFixed(3));
}

fit();
addEventListener("resize", fit);
applyTheme();
dark.addEventListener("change", applyTheme);
setupLanguage();
state.terms = (await (await fetch("/api/terms")).json()) as Terms;
if (state.terms.accepted) {
  state.settings = (await (await fetch("/api/settings")).json()) as Settings;
  await setup();
  startApp();
} else showTerms();
