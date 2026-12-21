import { $ } from "./dom.ts";

export type View = "speak" | "convert" | "clean";
export const views: View[] = ["speak", "convert", "clean"];

export function go(view: View) {
  $(document, ".terms").hidden = true;
  for (const section of document.querySelectorAll<HTMLElement>(".view")) {
    section.hidden = section.dataset.view !== view;
  }
  for (const button of document.querySelectorAll<HTMLElement>(".rail [data-go]")) {
    if (button.dataset.go === view) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  localStorage.setItem("view", view);
}
