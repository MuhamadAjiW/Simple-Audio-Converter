---
name: write-flow
description: Write or change a flow test that drives the real page in Chrome against the real server, with GitHub and the model hosts faked.
---

# Write a flow

1. Name the journey the way a person would do it, and make that the test's title.
2. Put it in `test/flows/<area>.spec.ts`, and import `test`, `expect` and the helpers from `test/support/app.ts`.
3. Start the app with `app.start()` for a first start, or `app.ready()` to begin past the license and the setup screen.
4. Set what the internet answers before the app asks, with `host.answer(path, …)`: a body, a status, `drop` for a lost connection, or `cut` for one that breaks partway. `host.seen` lists the requests the app made.
5. Find elements as a person would, by role and name, label, placeholder or text. Wait with `expect(…)` on what the page shows; Playwright retries until it holds.
6. Run it with `bun run test:flows test/flows/<file>`. Break the behaviour it covers once, watch it fail, and put the code back.

- The fakes stand in only for servers on the internet. The page, the server and the files on disk are real.
- `bun run check` refuses a test outside `test/flows/`, and a flow that sleeps, skips, uses `.only` or finds an element by test id.
- A job needs the real models, so Speak, Convert and Clean themselves stay with [Verify a change](../verify-change/SKILL.md).
