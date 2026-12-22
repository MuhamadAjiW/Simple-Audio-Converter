import type { UpdateInfo } from "../shared/api.ts";
import { $, fill, h } from "./dom.ts";
import { current, plural, t, translated } from "./i18n/translate.ts";
import { quit } from "./terms.ts";

/** The bullets under a release's `## What's new` heading, as plain text. */
function whatsNew(notes: string): string[] {
  const items: string[] = [];
  let inside = false;
  for (const line of notes.split(/\r?\n/)) {
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    if (heading) {
      if (inside) break;
      inside = /^what['’]s new$/i.test(heading[1]?.trim() ?? "");
    } else if (inside) {
      const bullet = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
      if (bullet) items.push(bullet[1] ?? "");
      else if (line.trim() && items.length) items[items.length - 1] += ` ${line.trim()}`;
    }
  }
  return items
    .map((item) =>
      item
        .replace(/<[^>]*>/g, "")
        .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/`([^`]*)`/g, "$1")
        .replace(/(\*\*|__|~~)(.+?)\1/g, "$2")
        .replace(/(?<![\w*])[*_](\S(?:.*?\S)?)[*_](?![\w*])/g, "$1")
        .trim(),
    )
    .filter(Boolean);
}

/** The version row of the help popup, which checks for, downloads and installs a newer release. */
export function setupUpdate(box: HTMLElement) {
  let poll = 0;
  let latest: UpdateInfo | null = null;
  const megabytes = (bytes: number) => t("{size} MB", { size: Math.round(bytes / 1e6) });
  const button = (className: string, text: string, onclick: () => void) => {
    const element = h("button", className, text);
    element.type = "button";
    element.onclick = onclick;
    return element;
  };
  const two = (top: Node | string, bottom: string) => h("span", "", top, h("br"), h("small", "", bottom));
  const call = async (path: string) => {
    const response = await fetch(`/api/update${path}`, { method: path ? "POST" : "GET" }).catch(() => null);
    if (response?.status === 204) return quit();
    if (response?.ok) answer(await response.json());
  };
  const news = $(document, ".news") as HTMLDialogElement;
  const help = $(document, ".help");
  $(news, ".close").onclick = () => news.close();
  // A modal dialog closes the help popup under it, so closing the dialog brings it back.
  news.onclose = () => {
    if (!help.matches(":popover-open")) help.showPopover();
  };
  news.onclick = (event) => {
    if (event.target === news) news.close();
  };
  const whatsNewLink = (info: UpdateInfo) => {
    const listed = info.changes.map((change) => ({ ...change, items: whatsNew(change.notes) }));
    if (info.state.phase !== "available" || !listed.some(({ items }) => items.length)) return [];
    const { version, size } = info.state;
    const show = () => {
      $(news, ".news-since").textContent = t("Since your version, {version}", { version: info.current });
      $(news, ".news-list").replaceChildren(
        ...listed.map((change) => {
          const date = new Date(change.date).toLocaleDateString(current().code, { day: "numeric", month: "short", year: "numeric" });
          const items = change.items.length ? [h("ul", "", ...change.items.map((item) => h("li", "", item)))] : [];
          return h("section", "", h("h3", "", change.version, h("small", "", date)), ...items);
        }),
      );
      $(news, ".news-foot small").textContent = t("Version {version} · {size}", { version, size: megabytes(size) });
      $(news, ".news-foot .pill").onclick = () => {
        news.close();
        void call("/download");
      };
      news.showModal();
      $(news, ".news-list").scrollTop = 0;
    };
    const label =
      listed.length > 1 ? plural(listed.length, "What's new in {count} version", "What's new in {count} versions") : t("What's new");
    return [h("div", "update-row", button("text-button", label, show))];
  };
  const render = (info: UpdateInfo) => {
    const { state } = info;
    const row = (...children: (Node | string)[]) => h("div", "update-row", ...children);
    const version = h("span", "", t("Version {version}", { version: info.current }));
    let rows: HTMLElement[];
    switch (state.phase) {
      case "idle":
        rows = [
          row(
            version,
            button("text-button", t("Check for updates"), () => void call("/check")),
          ),
        ];
        break;
      case "checking":
        rows = [row(version, h("small", "", h("i", "spinner"), t("Checking…")))];
        break;
      case "latest":
        rows = [row(version, h("small", "ok", t("✓ Latest version")))];
        break;
      case "available":
        rows = [
          row(
            two(
              h(
                "span",
                "",
                ...fill(t("{version} is available"), { version: h("b", "", t("Version {version}", { version: state.version })) }),
              ),
              t("You have {version} · {size}", { version: info.current, size: megabytes(state.size) }),
            ),
            button("pill", t("Download"), () => void call("/download")),
          ),
          ...whatsNewLink(info),
        ];
        break;
      case "downloading": {
        const bar = h("div", "bar", h("i"));
        (bar.firstElementChild as HTMLElement).style.width = `${(100 * state.received) / state.size}%`;
        rows = [
          row(
            two(
              t("Downloading {version}", { version: state.version }),
              t("{received} of {size}", { received: megabytes(state.received), size: megabytes(state.size) }),
            ),
            button("text-button", t("Cancel"), () => void call("/cancel")),
          ),
          bar,
        ];
        break;
      }
      case "ready": {
        const android = info.install === "android";
        rows = [
          row(
            two(
              h("span", "", ...fill(t("{version} is ready"), { version: h("b", "", state.version) })),
              android ? t("Android asks you to confirm") : t("The app closes and opens again"),
            ),
            button("pill", android ? t("Install") : t("Restart"), () => void call("/install")),
          ),
        ];
        break;
      }
      case "failed":
        rows = [
          row(
            h("span", "error", state.message),
            button("text-button", t("Try again"), () => void call("/check")),
          ),
        ];
        break;
    }
    box.replaceChildren(...rows);
  };
  const paint = translated(box, () => latest && render(latest));
  const answer = (info: UpdateInfo) => {
    latest = info;
    paint();
    window.clearTimeout(poll);
    if (info.state.phase === "downloading" || info.state.phase === "checking") poll = window.setTimeout(() => void call(""), 500);
  };
  $(document, ".help").addEventListener("toggle", (event) => {
    if ((event as ToggleEvent).newState === "open") void call("");
    else window.clearTimeout(poll);
  });
  void call("");
}
