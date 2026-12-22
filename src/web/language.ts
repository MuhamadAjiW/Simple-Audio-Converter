import { $, h, icon } from "./dom.ts";
import type { Code, Language } from "./i18n/languages.ts";
import { choose, current, offered, t, translated } from "./i18n/translate.ts";

const menu = $(document, ".language-menu");
const search = $<HTMLInputElement>(menu, "input");
const list = $(menu, ".options");
const empty = $(menu, ".empty");
const pill = $(document, ".language-pill");
const rail = $(document, ".rail");

/** Lower case without accents, so "francais" finds Français. */
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

let shown: readonly Language[] = [];
let active = 0;

/** The button the picker opened from, which focus goes back to. */
const opener = () => (rail.hidden ? pill : $(rail, ".language-button"));

function option(language: Language, index: number) {
  const chosen = language.code === current().code;
  const name = h("span", "", language.name);
  name.lang = language.code;
  const item = h("div", index === active ? "active" : "", name);
  if (language.english !== language.name) {
    const english = h("small", "", language.english);
    english.lang = "en";
    item.append(english);
  }
  if (chosen) item.append(icon("check"));
  item.id = `language-${language.code}`;
  item.setAttribute("role", "option");
  item.setAttribute("aria-selected", String(chosen));
  item.onclick = () => pick(language.code);
  item.onpointermove = () => move(index);
  return item;
}

function render() {
  const query = plain(search.value.trim());
  shown = offered.filter((language) => [language.name, language.english, language.code].some((each) => plain(each).includes(query)));
  active = Math.max(0, Math.min(active, shown.length - 1));
  list.replaceChildren(...shown.map(option));
  empty.hidden = shown.length > 0;
  move(active);
}

/** Marks the option the keyboard is on. */
function move(index: number) {
  active = index;
  for (const [at, item] of [...list.children].entries()) item.classList.toggle("active", at === index);
  const item = list.children[index];
  if (item) {
    search.setAttribute("aria-activedescendant", item.id);
    item.scrollIntoView({ block: "nearest" });
  } else search.removeAttribute("aria-activedescendant");
}

function pick(code: Code) {
  choose(code);
  menu.hidePopover();
}

export function setupLanguage() {
  const name = $(pill, "span");
  translated(pill, () => {
    name.textContent = current().name;
    name.lang = current().code;
    pill.setAttribute("aria-label", t("Language: {language}", { language: current().name }));
  });
  menu.addEventListener("beforetoggle", (event) => {
    if ((event as ToggleEvent).newState !== "open") return;
    const beside = !rail.hidden;
    menu.classList.toggle("beside", beside);
    // The rail is centred by a translate, which offsetTop leaves out.
    if (beside) menu.style.setProperty("--top", `${rail.offsetTop - rail.offsetHeight / 2}px`);
    search.value = "";
    active = Math.max(0, offered.indexOf(current()));
    render();
  });
  menu.addEventListener("toggle", (event) => {
    if ((event as ToggleEvent).newState === "open") return search.focus();
    const focused = document.activeElement;
    if (!focused || focused === document.body || menu.contains(focused)) opener().focus();
  });
  search.oninput = () => {
    active = 0;
    render();
  };
  search.onkeydown = (event) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && shown.length) {
      event.preventDefault();
      move((active + step + shown.length) % shown.length);
    } else if (event.key === "Enter" && shown[active]) {
      event.preventDefault();
      pick(shown[active]!.code);
    } else if (event.key === "Escape") {
      // A search field clears itself on Escape, so the popover would stay open.
      event.preventDefault();
      event.stopPropagation();
      menu.hidePopover();
    }
  };
}
