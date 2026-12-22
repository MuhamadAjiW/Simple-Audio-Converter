---
description: The page both platforms show, its script and its styles.
paths:
  - "src/web/**"
  - "src/shared/**"
---

# The page

You are editing the page that the desktop window and the Android WebView both load. It must work in WebView2, WebKit and Android's WebView, not only in Chrome.

- Build elements with `h()` and set text with `textContent` or a string child. Text from a file, a release note or the server never goes into `innerHTML`.
- Text a person reads goes through `t()` or `plural()` with its English as a literal, or `data-t` and `data-t-attrs` in `page.html`, and `bun run strings` updates `src/web/i18n/en.json`. Text an element keeps after the language changes comes from `translated()` or a function child of `h()`.
- Reach the app only through `fetch("/api/...")`. The page has no Node or Bun API, and Biome refuses one.
- Follow [the design guide](../../docs/design.md). Use the tokens in `:root` of `styles/base.css` for colour, radius, shadow, timing and type. A colour is a `light-dark()` pair, so both themes get it.
- Every animation and transition has to stop under `prefers-reduced-motion`, which `styles/motion.css`, imported last, already does for all elements. Don't override it.
- A button that shows only an icon has an `aria-label`. An icon beside text is `aria-hidden="true"`.
- A control the page adds also works on a phone-width screen and with a keyboard.
- Long work polls `/api` and shows progress. The page doesn't hang on one long request.
