# Design

How the page looks, moves and reads. The tokens are in `:root` of [`src/web/styles/base.css`](../src/web/styles/base.css), and [the page rule](../.claude/rules/page.md) lists what every change to the page keeps.

## Principles

- **Calm and plain.** One paper surface, warm off-white in light and green-black in dark, with one green accent. Colour marks the action and the state, not decoration.
- **The layout explains.** Copy is short, in sentence case, with no secondary label where the layout already says it. A message says what happened and what to do.
- **Everyone, everywhere.** Each screen works in both themes, at phone width, with a keyboard alone, and with reduced motion. The same page runs in WebView2, WebKit and Android's WebView.

## Colour

Every colour is a `light-dark()` pair, so a new colour is a new token with both values.

| Token               | Role                                    | Light     | Dark      |
| ------------------- | --------------------------------------- | --------- | --------- |
| `--bg`              | The page                                | `#faf8f3` | `#151916` |
| `--surface`         | Panels and cards                        | `#faf8f3` | `#1d231f` |
| `--fill`            | Fields, quiet buttons, the current page | `#f0ede4` | `#262d28` |
| `--fill-strong`     | Hovered or pressed fills                | `#e7e3d8` | `#303832` |
| `--border`          | Hairlines between parts                 | `#e4e0d5` | `#2e3731` |
| `--text`            | Text                                    | `#222a25` | `#f0f2e9` |
| `--text-muted`      | Hints, sizes and times                  | `#525e56` | `#aebbb0` |
| `--accent`          | The main action, progress and focus     | `#285747` | `#a8d5b7` |
| `--accent-hover`    | The accent under the pointer            | `#1d4537` | `#c0e6cb` |
| `--accent-contrast` | Text on the accent                      | `#faf8f3` | `#14281d` |
| `--error`           | Failures                                | `#a12d2a` | `#ffb4a8` |

Contrast against `--bg`, by the WCAG formula: text 13.9 in light and 15.7 in dark, muted text 6.4 and 8.9, the accent 7.8 and 10.9, errors 6.8 and 10.4. Text on the accent is 7.8 and 9.5. A new pair keeps text at 4.5 or more.

## Type

- **Instrument Sans** (`--font-ui`) for the interface, at weights 400, 500 and 600. **Instrument Serif** (`--font-serif`) for titles. A monospace face (`--font-mono`) for the license text.
- The fonts ship in `src/web/fonts/`, so the page looks the same offline and on every system.
- Every size is a token:

| Token         | Size  | Use                                                                          |
| ------------- | ----- | ---------------------------------------------------------------------------- |
| `--text-xs`   | 12 px | Small print: sizes, help's section titles, text buttons and the license text |
| `--text-s`    | 13 px | Hints, labels, segments, times and field names                               |
| `--text-m`    | 14 px | Lead text and links in help, on the setup screen and in What's new           |
| `--text-body` | 15 px | Body text, on a 22 px line                                                   |
| `--text-l`    | 16 px | The text typed for Speak                                                     |
| `--text-xl`   | 22 px | The title of the What's new dialog                                           |
| `--title-s`   | 26 px | The titles of the settings sheet and the help popup, in the serif            |
| `--title-m`   | 32 px | Page titles in a narrow window, in the serif                                 |
| `--title-l`   | 40 px | Page titles, in the serif, on a 46 px line                                   |

## Shape and depth

| Token                    | Use                                                                           |
| ------------------------ | ----------------------------------------------------------------------------- |
| `--radius-control` 10 px | Fields, links and small boxes                                                 |
| `--radius-row` 14 px     | Rows in the list of earlier results                                           |
| `--radius-card` 20 px    | The drop area, the help popup, dialogs and the toast                          |
| `--radius-panel` 24 px   | The form and results panels, and the settings sheet                           |
| `--shadow-raised`        | Controls that sit on a surface: the rail, the help button, the chosen segment |
| `--shadow-panel`         | What floats over the page: panels, the sheet, help, dialogs and the toast     |

Pills and round buttons use `999px` and `50%`. `--backdrop` dims the page behind a dialog and is the same in both themes.

## Motion

- `--duration-fast` 120 ms for hover and press, `--duration-base` 220 ms for a change of state, `--duration-slow` 360 ms for panels and pages arriving.
- `--ease-out` is the default curve. `--ease-spring` overshoots a little, for buttons and icons that respond to a press.
- Motion shows where something came from or that something is working. It never delays what the person asked for.
- Every `@keyframes` lives in `styles/keyframes.css`. A script that animates reads `--duration-*` and `--ease-*` from the page, so the timing has one source.
- `styles/motion.css`, imported last, stops every animation and transition under `prefers-reduced-motion`.

## Layout

- **1100 px and wider:** the form and the results sit side by side and fill the window's height.
- **Below 1100 px:** the panels stack, and the form stays centred until a result appears below it.
- **720 px and narrower:** the rail moves to the bottom of the screen, the settings sheet rises from the bottom, and secondary hints are hidden.
- Past 1440 × 900 the whole page scales up with the window, to at most 1.3 times, through `--zoom`.

## Controls

- Icons are 20 px line drawings on a 24-unit grid, with a 1.7 stroke and round caps and joins.
- An icon-only button has an `aria-label` and a `title`; an icon beside text is `aria-hidden="true"`.
- The main action of a screen is the one accent button. Other actions are quiet buttons, text buttons or segments.
- A choice between a few options is a row of segments; the chosen one is raised, and says so with `aria-pressed` or, for tabs, `aria-selected`.
- Long work shows progress and can be cancelled, and the page polls `/api` instead of waiting on one request.

## Checking a change

- Look at it in both themes, at 720 px wide and below, with the keyboard alone, and with reduced motion turned on.
- Put screenshots of each theme in the pull request when colours or layout change.
