import type { Code } from "../languages.ts";

/** A translation: each English source to its text, or for a count-dependent source, a text per plural category of the language. */
export type Catalog = Record<string, string | Partial<Record<Intl.LDMLPluralRule, string>>>;

export const locales: Partial<Record<Code, Catalog>> = {};
