---
name: verify-change
description: Prove a change works in the real app on every platform it touches, with screenshots and video for the pull request, and record what was not verified.
---

# Verify a change

1. Run `bun run check` and `bun run test:flows`. Both must pass.
2. Use the change the way a person would, on each surface it touches:
   - **The page or the desktop server:** `bun run dev --browser`, or the window with `bun run dev`. Set `SIMPLE_AUDIO_CONVERTER_DATA` to an empty scratch folder so your own settings and models stay untouched; link the repository's `models/` into it to skip the download.
   - **A bundle, an installer path or the updater:** build it with `bun run bundle --target <target>` and run the result from a scratch folder.
   - **Android:** `bun run bundle --target android-arm64`, install it on an emulator or a phone, and call `/api` through `adb forward tcp:47861 tcp:47860`.
   - **Windows on a Mac:** run the `.exe` under Wine when no Windows machine is at hand, and say so.
3. Check the edges the change could break: the other theme, a phone-width window, the other platform's `/api`, and a first start with no settings.
4. Keep the evidence in `dist/qa/<PR number>/`, which Git ignores, and never in `test-results/`, which every flow run empties: the commands, the server's answers, a screenshot per step, and a short video when a still cannot show the behaviour.
5. Write the pull request's **Manual QA** section from it, as [Manual QA](#manual-qa) says.
6. Stop every process you started, by its process id, and delete scratch folders you made.

## Manual QA

A change to what a person sees or does in the app needs Manual QA: a page, a control, a message, a layout, a download, or Android's handling of any of them. A change only to docs, tests or the harness does not. The flows and `bun run check` do not satisfy it, because the flows run on fake models and never look at the page.

1. Hand the journey to the [qa agent](../../../.claude/agents/qa.md): what changed, what should happen, the commit, the platforms, and an evidence folder under `dist/qa/`. It walks the journey with the real models and reports each step with a screenshot.
2. Fix what it finds, then have it walk the journey again.
3. In the PR, fill in **Setup**, **Steps and results**, **Evidence** and **Gaps** from its report. Each step has its expected and observed result, and its screenshot.
4. Upload each screenshot and video as a PR attachment, with the same absolute path in the body's Markdown and in `--attach`:

   ```sh
   gh pr edit <number> --body-file <body.md> --attach /absolute/path/to/step.png
   ```

5. Open each attachment's URL, check that it is the image or video you meant, and read the saved body for a local path left behind. A failed upload can still change the body, so read it before you retry.

Never commit QA media; `bun run check:harness` refuses an image or a video outside `assets/`, `docs/screenshots/` and Android's `res/`. When a tool, a device or the models block a step, name the gap and keep the PR a draft. The maintainer may waive a step.
