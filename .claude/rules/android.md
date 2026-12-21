---
description: The Android app, its server and its Convert, Clean and Speak code.
paths:
  - "android/**"
---

# The Android app

You are editing the Android app. It shows the same page as the desktop and has to behave the same way, through the [/api contract](api.md).

- Keep the package id `io.github.muhamadajiw.simpleaudioconverter`. Android installs an update only over the same package id and signing key.
- The app has no AndroidX and targets arm64 only, from Android 10. Add a library only when the platform lacks the feature.
- Kotlin warnings fail the build. `bun run check:android` compiles the app without the native build.
- Work that takes more than a moment runs off the main thread, and the page polls for its progress.
- `core/` mirrors `src/jobs/convert/`, `src/jobs/clean/` and `src/shared/audio.ts`. A fix to the numbers on one side is checked against the other.
- Verify on an emulator or a phone: `bun run bundle --target android-arm64`, then `adb install`. Without the release key it builds a debug-signed APK, which can't replace a release install; uninstall that first.
