// Translates the page's English that has no translation yet, with a local model behind an OpenAI-compatible chat API.
// Usage: bun scripts/translate.ts --url http://127.0.0.1:8080 [--model name] [code ...]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Code, languages } from "../src/web/i18n/languages.ts";

type Plural = Partial<Record<Intl.LDMLPluralRule, string>>;
type Source = string | { one: string; other: string };
type Entry = string | Plural;

const root = join(import.meta.dir, "..");
const folder = join(root, "src/web/i18n/locales");
const en = JSON.parse(readFileSync(join(root, "src/web/i18n/en.json"), "utf8")) as Record<string, Source>;
// Where a short source appears, for the ones whose meaning its words leave open.
const notes = JSON.parse(readFileSync(join(root, "src/web/i18n/notes.json"), "utf8")) as Record<string, string>;

const args = process.argv.slice(2);
const flag = (name: string) => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? undefined : args.splice(at, 2)[1];
};
const url = (flag("url") ?? process.env.TRANSLATE_URL)?.replace(/\/+$/, "").replace(/\/v1$/, "");
let model = flag("model") ?? process.env.TRANSLATE_MODEL;
if (!url) throw new Error("Give the model server's address with --url or TRANSLATE_URL.");
const wanted = args.length ? args : languages.map(({ code }) => code).filter((code) => code !== "en");
const targets = wanted.map((code) => {
  const language = languages.find((each) => each.code === code);
  if (!language || code === "en") throw new Error(`Unknown language ${code}`);
  return language;
});

if (!model) {
  const listed = (await (await fetch(`${url}/v1/models`)).json()) as { data: { id: string }[] };
  model = listed.data[0]?.id;
  if (!model) throw new Error("The server lists no model; give one with --model.");
}

// Languages written in Latin letters, where English words in a translation can be right.
const latin = new Set<string>(["da", "nl", "fi", "fr", "de", "id", "it", "ms", "nb", "pl", "pt-BR", "es", "sw", "sv", "tl", "tr", "vi"]);
// The scripts each language is written in, beside Latin for names and numbers.
const scripts: Record<Code, RegExp> = {
  en: /$^/g,
  ar: /\p{Script=Arabic}/gu,
  my: /\p{Script=Myanmar}/gu,
  "zh-Hans": /\p{Script=Han}/gu,
  "zh-Hant": /\p{Script=Han}/gu,
  el: /\p{Script=Greek}/gu,
  he: /\p{Script=Hebrew}/gu,
  hi: /\p{Script=Devanagari}/gu,
  ja: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu,
  km: /\p{Script=Khmer}/gu,
  ko: /[\p{Script=Hangul}\p{Script=Han}]/gu,
  lo: /\p{Script=Lao}/gu,
  ru: /\p{Script=Cyrillic}/gu,
  th: /\p{Script=Thai}/gu,
  da: /$^/g,
  nl: /$^/g,
  fi: /$^/g,
  fr: /$^/g,
  de: /$^/g,
  id: /$^/g,
  it: /$^/g,
  ms: /$^/g,
  nb: /$^/g,
  pl: /$^/g,
  "pt-BR": /$^/g,
  es: /$^/g,
  sw: /$^/g,
  sv: /$^/g,
  tl: /$^/g,
  tr: /$^/g,
  vi: /$^/g,
};
const names = new Set([
  "VoxCPM2",
  "CosyVoice",
  "GitHub",
  "ZIP",
  "WAV",
  "MP3",
  "Apache",
  "GB",
  "MB",
  "GPU",
  "CPU",
  "Android",
  "Seed",
  "Open",
  "Source",
  "open",
  "source",
]);
const placeholders = (text: string) =>
  [...text.matchAll(/\{\w+\}/g)]
    .map(([match]) => match)
    .sort()
    .join(" ");
const sources = (source: Source) => (typeof source === "string" ? [source] : [source.one, source.other]);

/** Why `answer` is not in `code`'s own script, or nothing when it is: in a non-Latin script, Latin words come only from the English. */
function foreign(code: Code, source: string, answer: string): string | undefined {
  if (/^(zero|one|two|few|many|other)\s*[:.]/i.test(answer)) return "starts with a plural form's name";
  const other = answer.replace(/[\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/gu, "").replace(scripts[code], "");
  if (other) return `has letters of another script: ${[...new Set(other)].join("")}`;
  if (latin.has(code)) return undefined;
  if (answer === source && /\p{L}{3}/u.test(source.replace(/\{\w+\}/g, ""))) return "is still English";
  const known = new Set(source.toLowerCase().match(/[a-z]+/g) ?? []);
  const stray = (answer.replace(/\{\w+\}/g, "").match(/[A-Za-z]+/g) ?? []).filter(
    (word) => !known.has(word.toLowerCase()) && !names.has(word),
  );
  return stray.length ? `has Latin text the English lacks: ${stray.join(" ")}` : undefined;
}

/** Whether two words in a row appear twice, which a model that restarts a sentence leaves behind. */
function repeats(text: string) {
  const words = text
    .toLowerCase()
    .split(/[\s-]+/)
    .filter(Boolean);
  const pairs = words.slice(1).map((word, at) => `${words[at]} ${word}`);
  return new Set(pairs).size < pairs.length;
}

/** Why an answer for `key` is unusable in `code`, or nothing when it is usable. */
function problem(code: Code, key: string, answer: unknown): string | undefined {
  const source = en[key]!;
  const expected = placeholders(sources(source).at(-1)!);
  if (typeof source === "string") {
    if (typeof answer !== "string" || !answer.trim()) return "is not a string";
    if (placeholders(answer) !== expected) return `keeps ${placeholders(answer) || "no placeholders"}, not ${expected}`;
    if (repeats(answer) && !repeats(source)) return "repeats itself";
    return foreign(code, source, answer);
  }
  const categories = new Intl.PluralRules(code).resolvedOptions().pluralCategories;
  if (typeof answer !== "object" || answer === null) return "is not an object of plural forms";
  const forms = answer as Record<string, unknown>;
  if (typeof forms.other !== "string" || !forms.other.trim()) return 'lacks the "other" form';
  // A form the language lacks is dropped, and one it has but the answer lacks falls back to "other" in the page.
  for (const category of categories) {
    const form = forms[category];
    if (form === undefined) continue;
    if (typeof form !== "string" || !form.trim()) return `has an empty "${category}" form`;
    // The zero, one and two forms may name their number in words instead of {count}.
    const wanted = ["zero", "one", "two"].includes(category) ? placeholders(form.replace("{count}", "")) : placeholders(form);
    const want = ["zero", "one", "two"].includes(category) ? placeholders(source.other.replace("{count}", "")) : expected;
    if (wanted !== want) return `"${category}" keeps ${placeholders(form) || "no placeholders"}`;
    const why = foreign(code, source.other, form);
    if (why) return `"${category}" ${why}`;
  }
  return undefined;
}

/** `entry` with only the plural forms `code` uses. */
function used(code: Code, entry: Entry): Entry {
  if (typeof entry === "string") return entry;
  const categories = new Intl.PluralRules(code).resolvedOptions().pluralCategories as string[];
  return Object.fromEntries(Object.entries(entry).filter(([category]) => categories.includes(category)));
}

// Numbered lines, not JSON: inside a JSON string the model garbles some phrases it writes correctly as plain text.
async function chat(system: string, user: string): Promise<string> {
  const response = await fetch(`${url}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model,
      temperature: 0,
      chat_template_kwargs: { enable_thinking: false },
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  if (!response.ok) throw new Error(`The model server answered ${response.status}: ${await response.text()}`);
  const body = (await response.json()) as { choices: { message: { content: string } }[] };
  return body.choices[0]?.message.content ?? "";
}

/** Translations for `keys`: one numbered line per text, and per plural form. */
async function ask(code: Code, keys: string[]): Promise<Record<string, unknown>> {
  const language = languages.find((each) => each.code === code)!;
  const categories = new Intl.PluralRules(code).resolvedOptions().pluralCategories;
  const lines = keys.flatMap((key, at) => {
    const source = en[key]!;
    return typeof source === "string" ? [`${at + 1}. ${source}`] : [`${at + 1}.one. ${source.one}`, `${at + 1}.other. ${source.other}`];
  });
  const where = keys.flatMap((key, at) => (notes[key] ? [`${at + 1}: ${notes[key]}`] : []));
  const system = [
    `Translate the interface text of Simple Audio Converter, a desktop and Android app that reads text aloud, says a recording again in another voice and splits speech from its background, into ${language.english} (${language.code}).`,
    "Each line is a numbered English text. Answer with the same numbers, one line each, the translation only.",
    `Lines numbered N.one and N.other are the forms of one plural. Answer those with one line per form ${language.english} uses, numbered N.<form>: ${categories.join(", ")}.`,
    "Keep every {placeholder} exactly as written. Keep the product and model names VoxCPM2, CosyVoice 3, GitHub, ZIP, WAV and MP3 as they are.",
    "Match the length and tone of the English: buttons and labels stay as short, and sentences stay plain and friendly. Use one consistent form of address.",
    ...(where.length ? ["Where some lines appear in the app:", ...where] : []),
  ].join("\n");
  const answers: Record<string, unknown> = {};
  const text = await chat(system, lines.join("\n"));
  for (const line of text.split("\n")) {
    const match = line.trim().match(/^(\d+)\.(?:(zero|one|two|few|many|other)[.:])?\s*(.*)$/);
    const key = match && keys[Number(match[1]) - 1];
    if (!match || !key || !match[3]) continue;
    if (typeof en[key] === "string") answers[key] = match[3];
    else answers[key] = { ...(answers[key] as object), [match[2] ?? "other"]: match[3] };
  }
  // Asked for one text, the model often leaves its number off.
  const [only] = keys;
  if (keys.length === 1 && only && typeof en[only] === "string" && !(only in answers)) answers[only] = text.trim().split("\n")[0];
  return answers;
}

for (const { code, english } of targets) {
  const file = join(folder, `${code}.json`);
  const saved = (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}) as Record<string, Entry>;
  // A string kept from an earlier run stays unless its source changed shape or it no longer passes.
  const done: Record<string, Entry> = Object.fromEntries(
    Object.entries(saved).filter(([key, value]) => key in en && !problem(code, key, value)),
  );
  let missing = Object.keys(en).filter((key) => !(key in done));
  const fresh = new Set(missing);
  for (let round = 1; missing.length && round <= 3; round++) {
    console.log(`${english}: ${missing.length} strings, round ${round}`);
    const answers = await ask(code, missing).catch((error: Error) => {
      console.log(`  ${error.message}`);
      return {} as Record<string, unknown>;
    });
    for (const key of missing) {
      const why = key in answers ? problem(code, key, answers[key]) : "is missing";
      if (why) console.log(`  ${JSON.stringify(key)} ${why}`);
      else done[key] = used(code, answers[key] as Entry);
    }
    missing = Object.keys(en).filter((key) => !(key in done));
  }
  // A glitch in a long answer leaves a hyphen the English lacks; the same text asked alone comes back whole.
  const joined = (text: string) => /\p{L}-\p{L}/u.test(text);
  for (const key of Object.keys(done).filter((key) => fresh.has(key) && !sources(en[key]!).some(joined))) {
    const value = done[key]!;
    if (!(typeof value === "string" ? [value] : Object.values(value)).some(joined)) continue;
    const alone = (await ask(code, [key]).catch(() => ({}) as Record<string, unknown>))[key];
    if (alone === undefined || problem(code, key, alone) || JSON.stringify(alone) === JSON.stringify(value)) continue;
    console.log(`  asked alone ${JSON.stringify(key)}: ${JSON.stringify(value)} -> ${JSON.stringify(alone)}`);
    done[key] = used(code, alone as Entry);
  }
  mkdirSync(folder, { recursive: true });
  const ordered = Object.fromEntries(
    Object.keys(en)
      .filter((key) => key in done)
      .map((key) => [key, done[key]]),
  );
  writeFileSync(file, `${JSON.stringify(ordered, null, 2)}\n`);
  console.log(
    `${english}: ${Object.keys(ordered).length} of ${Object.keys(en).length} translated${missing.length ? `; ${missing.length} stay English` : ""}`,
  );
}

const files = languages.filter(({ code }) => code !== "en" && existsSync(join(folder, `${code}.json`)));
writeFileSync(
  join(folder, "index.ts"),
  [
    'import type { Code } from "../languages.ts";',
    ...files.map(({ code }) => `import ${code.replace("-", "_")} from "./${code}.json";`),
    "",
    "/** A translation: each English source to its text, or for a count-dependent source, a text per plural category of the language. */",
    "export type Catalog = Record<string, string | Partial<Record<Intl.LDMLPluralRule, string>>>;",
    "",
    `export const locales: Partial<Record<Code, Catalog>> = { ${files.map(({ code }) => `"${code}": ${code.replace("-", "_")}`).join(", ")} };`,
    "",
  ].join("\n"),
);
Bun.spawnSync(["bun", "x", "biome", "check", "--write", join(folder, "index.ts")], { cwd: root });
