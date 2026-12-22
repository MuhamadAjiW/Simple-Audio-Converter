import { translated } from "./i18n/translate.ts";

const paths = {
  play: '<path d="M8 5.5v13l10-6.5Z"/>',
  pause: '<path d="M8 5.5v13M16 5.5v13"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  upload: '<path d="M12 20V9m-4.5 4.5L12 9l4.5 4.5M5 4.5h14"/>',
  microphone: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="1.5"/>',
  download: '<path d="M12 4v11m-4.5-4.5L12 15l4.5-4.5M5 19.5h14"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4v4.5H15"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  alert: '<path d="M12 7v6M12 16.5v.2"/>',
  warning: '<circle cx="12" cy="12" r="8.5"/><path d="M12 8v5M12 16.5v.2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  text: '<path d="M7 3.5h7l4 4v12.5a.5.5 0 0 1-.5.5h-10.5a.5.5 0 0 1-.5-.5V4a.5.5 0 0 1 .5-.5ZM14 3.5V8h4M9 12h6M9 15.5h6"/>',
  spinner: '<path d="M12 3.5a8.5 8.5 0 1 1-8.5 8.5"/>',
};

/** A child of `h()`: a node, a fixed string, or text that follows the chosen language. */
type Child = Node | string | (() => string);

export function icon(name: keyof typeof paths, filled = false): SVGSVGElement {
  const template = document.createElement("template");
  template.innerHTML = `<svg viewBox="0 0 24 24" class="${filled ? "filled" : ""}" aria-hidden="true">${paths[name]}</svg>`;
  return template.content.firstElementChild as SVGSVGElement;
}

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", ...children: Child[]): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  for (const child of children) {
    if (typeof child !== "function") element.append(child);
    else {
      const text = document.createTextNode("");
      translated(element, () => (text.data = child()));
      element.append(text);
    }
  }
  return element;
}

/** Sets what a control is called, and its tooltip. */
export function named(el: Element, label: string, title = label) {
  el.setAttribute("aria-label", label);
  el.setAttribute("title", title);
}

export function iconButton(name: keyof typeof paths, label: () => string, filled = false): HTMLButtonElement {
  const button = h("button", "icon-button", icon(name, filled));
  button.type = "button";
  translated(button, () => named(button, label()));
  return button;
}

/** A translated text as nodes, with each `{name}` in it replaced by the node in `parts`. */
export function fill(text: string, parts: Record<string, Node>): (Node | string)[] {
  return text.split(/(\{\w+\})/).map((piece) => parts[piece.slice(1, -1)] ?? piece);
}

export const clock = (seconds: number) => {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
};

const toast = $(document, ".toast");
let toastTimer = 0;
export function fail(message: string) {
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.hidden = true), 6000);
}

/** Gives focus back after the pressed control was removed: to the Remove button now at `index`, else the first control in `within`. */
export function refocus(within: HTMLElement, index: number) {
  const active = document.activeElement;
  if (active && active !== document.body && active.isConnected) return;
  const removes = [...within.querySelectorAll<HTMLButtonElement>("button.remove:not(:disabled)")];
  (removes[Math.min(index, removes.length - 1)] ?? within.querySelector<HTMLElement>("button:not(:disabled), textarea"))?.focus();
}

export function $<T extends Element = HTMLElement>(root: ParentNode, selector: string): T {
  return root.querySelector(selector) as T;
}
