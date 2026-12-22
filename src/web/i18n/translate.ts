import { type Code, type Language, languages } from "./languages.ts";
import { type Catalog, locales } from "./locales/index.ts";

type Values = Record<string, string | number>;

/** English, and each language that has a translation file. */
export const offered: readonly Language[] = languages.filter((each) => each.code === "en" || locales[each.code]);

let language: Language = languages[0];
let catalog: Catalog = {};
let rules = new Intl.PluralRules("en");

export const current = () => language;

function fill(text: string, values: Values) {
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole));
}

function lookup(source: string): string {
  const found = catalog[source];
  return typeof found === "string" ? found : source;
}

/** The text for an English source in the chosen language, with `{name}` filled from `values`. */
export function t(source: string, values: Values = {}): string {
  return fill(lookup(source), values);
}

/** The text for `count` of something, from its English one and other forms, with `{count}` filled in. */
export function plural(count: number, one: string, other: string, values: Values = {}): string {
  const found = catalog[one];
  const english = count === 1 ? one : other;
  const forms = typeof found === "object" ? found : {};
  const text = typeof found === "string" ? found : (forms[rules.select(count)] ?? forms.other ?? english);
  return fill(text, { ...values, count });
}

const painters = new WeakMap<Element, (() => void)[]>();

/** Runs `paint` now, and again whenever the language changes while `el` is on the page; returns `paint`. */
export function translated(el: Element, paint: () => void): () => void {
  paint();
  painters.set(el, [...(painters.get(el) ?? []), paint]);
  el.setAttribute("data-translated", "");
  return paint;
}

// The page's own English, read once before it is replaced.
const statics = [...document.querySelectorAll("[data-t], [data-t-attrs]")].map((el) => ({
  el,
  text: el.hasAttribute("data-t") ? el.textContent : null,
  attrs: (el.getAttribute("data-t-attrs") ?? "")
    .split(" ")
    .filter(Boolean)
    .map((name) => ({ name, source: el.getAttribute(name) ?? "" })),
}));

function use(code: string) {
  language = offered.find((each) => each.code === code) ?? languages[0];
  catalog = locales[language.code] ?? {};
  rules = new Intl.PluralRules(language.code);
  document.documentElement.lang = language.code;
  document.documentElement.dir = language.dir;
  for (const { el, text, attrs } of statics) {
    if (text !== null) el.textContent = lookup(text);
    for (const { name, source } of attrs) el.setAttribute(name, lookup(source));
  }
  // A snapshot, so an element a painter rebuilds is painted once, by its builder.
  for (const el of [...document.querySelectorAll("[data-translated]")]) {
    if (el.isConnected) for (const paint of painters.get(el) ?? []) paint();
  }
}

/** Shows the page in `code` from now on, without a reload. */
export function choose(code: Code) {
  localStorage.setItem("language", code);
  use(code);
}

/** The language a browser tag asks for, by the code of the registry. */
function codeOf(tag: string): string {
  const lower = tag.toLowerCase();
  const [base = ""] = lower.split("-");
  if (base === "zh") return /^zh-(hant|tw|hk|mo)\b/.test(lower) ? "zh-Hant" : "zh-Hans";
  if (base === "pt") return "pt-BR";
  if (base === "no" || base === "nn" || base === "nb") return "nb";
  if (base === "fil") return "tl";
  return base;
}

function initial(): string {
  const stored = localStorage.getItem("language");
  if (offered.some((each) => each.code === stored)) return stored!;
  const asked = navigator.languages.map(codeOf).find((code) => offered.some((each) => each.code === code));
  return asked ?? "en";
}

use(initial());
