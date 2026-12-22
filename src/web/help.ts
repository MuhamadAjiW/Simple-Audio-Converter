import { $, fail } from "./dom.ts";
import { t } from "./i18n/translate.ts";
import { openSheet } from "./sheet.ts";
import { readTerms } from "./terms.ts";
import { setupUpdate } from "./update.ts";

export function setupHelp() {
  const help = $(document, ".help");
  $(document, ".help-button").hidden = false;
  for (const link of help.querySelectorAll<HTMLElement>("[data-link]")) {
    link.onclick = async () => {
      const response = await fetch(`/api/open/${link.dataset.link}`, { method: "POST" }).catch(() => null);
      if (!response?.ok) fail(t("The browser could not be opened."));
    };
  }
  $(help, ".notices").onclick = () => {
    help.hidePopover();
    openSheet(false);
    readTerms();
  };
  setupUpdate($(help, ".update"));
}
