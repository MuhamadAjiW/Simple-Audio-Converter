## Why

<!-- What someone using the app, or working on it, gains. Link the issue: Closes #123 -->

## What changes

<!-- One bullet per part, named by what it does. -->

-

## Validation

- [ ] `bun run check` passes
- [ ] `bun run test:flows` passes
- [ ] The README describes any change someone using the app would notice
- [ ] An `/api` change is made in both `src/server/server.ts` and `Server.kt`

### Manual QA

<!-- Required for a change to what a person sees or does in the app. Otherwise, say why it does not apply. One check per bullet. -->

#### Setup

- Commit tested:
- Platform and runtime: <!-- the desktop window, the page in a browser, or Android on an emulator or a phone; with the viewport -->
- Models: <!-- the real models, or the flow suite's fakes -->

#### Steps and results

- Action. Expected result. Observed result.
- Edge, such as a cancel, a bad input, phone width or the other theme. Expected result. Observed result.

#### Evidence

<!-- Embed a screenshot for each step, captioned with what it shows. Add a short video when a still cannot show it, such as progress or a cancel. Upload them as PR attachments; never commit them. -->

#### Gaps

<!-- What you could not run or check, such as a system you don't have, or "None". The PR stays a draft while required evidence is missing. -->
