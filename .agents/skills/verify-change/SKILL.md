---
name: verify-change
description: Prove a change works in the real app on every platform it touches, and record what was not verified.
---

# Verify a change

1. Run `bun run check` and `bun run test:flows`. Both must pass.
2. Use the change the way a person would, on each surface it touches:
   - **The page or the desktop server:** `bun run dev --browser`, or the window with `bun run dev`. Set `SIMPLE_AUDIO_CONVERTER_DATA` to an empty scratch folder so your own settings and models stay untouched; link the repository's `models/` into it to skip the download.
   - **A bundle, an installer path or the updater:** build it with `bun run bundle --target <target>` and run the result from a scratch folder.
   - **Android:** `bun run bundle --target android-arm64`, install it on an emulator or a phone, and call `/api` through `adb forward tcp:47861 tcp:47860`.
   - **Windows on a Mac:** run the `.exe` under Wine when no Windows machine is at hand, and say so.
3. Check the edges the change could break: the other theme, a phone-width window, the other platform's `/api`, and a first start with no settings.
4. Keep the evidence: the commands, the server's answers and screenshots. Put screenshots in `dist/`, which Git ignores.
5. In the pull request, list what you ran under **Validation** and what you could not run under **Unverified**.
6. Stop every process you started, by its process id, and delete scratch folders you made.
