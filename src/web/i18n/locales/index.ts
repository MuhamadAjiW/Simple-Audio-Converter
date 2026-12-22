import type { Code } from "../languages.ts";
import ar from "./ar.json";
import da from "./da.json";
import de from "./de.json";
import el from "./el.json";
import es from "./es.json";
import fi from "./fi.json";
import fr from "./fr.json";
import he from "./he.json";
import hi from "./hi.json";
import id from "./id.json";
import it from "./it.json";
import ja from "./ja.json";
import km from "./km.json";
import ko from "./ko.json";
import lo from "./lo.json";
import ms from "./ms.json";
import my from "./my.json";
import nb from "./nb.json";
import nl from "./nl.json";
import pl from "./pl.json";
import pt_BR from "./pt-BR.json";
import ru from "./ru.json";
import sv from "./sv.json";
import sw from "./sw.json";
import th from "./th.json";
import tl from "./tl.json";
import tr from "./tr.json";
import vi from "./vi.json";
import zh_Hans from "./zh-Hans.json";
import zh_Hant from "./zh-Hant.json";

/** A translation: each English source to its text, or for a count-dependent source, a text per plural category of the language. */
export type Catalog = Record<string, string | Partial<Record<Intl.LDMLPluralRule, string>>>;

export const locales: Partial<Record<Code, Catalog>> = {
  ar: ar,
  my: my,
  "zh-Hans": zh_Hans,
  "zh-Hant": zh_Hant,
  da: da,
  nl: nl,
  fi: fi,
  fr: fr,
  de: de,
  el: el,
  he: he,
  hi: hi,
  id: id,
  it: it,
  ja: ja,
  km: km,
  ko: ko,
  lo: lo,
  ms: ms,
  nb: nb,
  pl: pl,
  "pt-BR": pt_BR,
  ru: ru,
  es: es,
  sw: sw,
  sv: sv,
  tl: tl,
  th: th,
  tr: tr,
  vi: vi,
};
