# Repository guide

| Task                                                | Read first                                                 |
| --------------------------------------------------- | ---------------------------------------------------------- |
| Run, build or bundle the app                        | [README.md](README.md#build-from-source)                   |
| Change the page                                     | [Page rule](.claude/rules/page.md)                         |
| Change how the page looks or moves                  | [Design guide](docs/design.md)                             |
| Change the desktop server or its workers            | [Server rule](.claude/rules/server.md)                     |
| Change an `/api` route or its JSON                  | [API rule](.claude/rules/api.md)                           |
| Change the Android app                              | [Android rule](.claude/rules/android.md)                   |
| Investigate a bug                                   | [Fix a bug](.agents/skills/fix-bug/SKILL.md)               |
| Verify a change                                     | [Verify a change](.agents/skills/verify-change/SKILL.md)   |
| Write or change a flow                              | [Write a flow](.agents/skills/write-flow/SKILL.md)         |
| Open or update a pull request                       | [Open a PR](.agents/skills/open-pr/SKILL.md)               |
| Publish a release                                   | [Release](.agents/skills/release/SKILL.md)                 |
| Record a correction or a review finding             | [Capture a lesson](.agents/skills/capture-lesson/SKILL.md) |
| Change a rule, a skill, an agent, a hook or a check | [The harness](.claude/README.md)                           |

## What the app is

Simple Audio Converter reads text aloud in a chosen voice (Speak, VoxCPM2), says a recording again in another voice (Convert, CosyVoice 3) and splits speech from its background (Clean, Inworld Voice Isolator). Everything runs on the person's device.

- **Desktop** is one Bun executable for Windows, macOS and Linux. It shows `src/web/page.html` in a native window and serves `/api` on `127.0.0.1:47860` from a worker thread. The same executable runs again as the ONNX worker for Convert and Clean, and Speak runs the bundled `voxcpm2-cli`.
- **Android** is a Kotlin app. A WebView shows the same page, and `Server.kt` serves the same `/api` on the same port.
- The README is the user's manual. A change a user can notice updates it in the same pull request.

## Structure

| Path            | Holds                                                                                                                                   |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `src/main.ts`   | The entry point: the app, or a job's worker when run as one                                                                             |
| `src/desktop/`  | The window, opening links, the Windows runtime check, unpacking the bundled tools, and `paths.ts`, every folder the app reads or writes |
| `src/server/`   | The desktop `/api` in `server.ts`, the license, the pinned models and their download, and updates                                       |
| `src/jobs/`     | One job at a time, each in its own process: Speak's `voxcpm2-cli` run, and Convert and Clean on ONNX Runtime                            |
| `src/shared/`   | Code the page and the server both run: WAV audio, Speak's settings and text, and the types of `/api`'s answers                          |
| `src/web/`      | The page both platforms show: `page.html`, its script and its styles                                                                    |
| `android/`      | The Android app; `core/` holds its Convert, Clean and audio code                                                                        |
| `scripts/`      | Bundles, the VoxCPM2 build, the model fetch and the checks                                                                              |
| `types/`        | Declarations for imports TypeScript cannot type itself                                                                                  |
| `test/flows/`   | The flow suite                                                                                                                          |
| `test/support/` | The app and the fake internet hosts that the flows run                                                                                  |

## Boundaries

- `src/web/` and `src/shared/` are browser code. The page reaches the server only through `/api`. Biome refuses a Node module in either, and an import from `src/server/`, `src/desktop/` or `src/jobs/`.
- Two servers implement `/api`: `src/server/server.ts` and `android/.../Server.kt`. A route, a field or a status code changes in both in the same pull request.
- Models are pinned in `src/server/models.json` by address, SHA-256 and size, and both platforms read that file.
- Every path the desktop app touches comes from `src/desktop/paths.ts`.
- The app works offline. It reaches the network only to download models on first start, to fetch Microsoft's Visual C++ installer on Windows, and to check for updates when asked. Any other request needs a reason in the pull request and a change to the README's **Offline** line.
- Keep signing keys, passwords, tokens, personal paths and real recordings out of tracked files.

## Working here

- Run `bun run check` before committing. `bun run format` applies formatting and safe fixes. The pre-commit hook runs `bun run check:fast`, plus the Android compile when Android files are staged; CI runs all of it.
- Open the pull request as a draft, with its Manual QA evidence attached, and stop there. The maintainer marks it ready and merges it, as [CONTRIBUTING.md](CONTRIBUTING.md) says.
- Write commit subjects and PR titles as `type(scope): summary` or `type: summary`. commitlint checks both.
- Pin every dependency to an exact version, with no range and no `latest`. Bun's version is pinned in `packageManager`.
- A comment you add is one line and says why. Leave existing comments as they are.
- Keep UI copy short, in English, with no secondary labels where the layout already explains.

## Tests

- A test is a flow: it drives the real page in Chrome against the real server, run from source on a scratch data folder. The only fakes are GitHub and the model hosts, behind their HTTP addresses.
- Write no unit test, and no test that only checks code, such as a mocked internal.
- `bun run test:flows` runs the suite. CI runs it after `bun run check`; the pre-commit hook does not.
- A job needs the real models, so Speak, Convert and Clean themselves are verified by running the app, as [Verify a change](.agents/skills/verify-change/SKILL.md) describes. Say in the PR what was not verified.
