---
name: release
description: Publish a new version of the app to GitHub Releases with all four files and in-app release notes.
---

# Publish a release

Publish only when the repository's owner asks for it. A release reaches everyone who presses **Check for updates**.

1. On an up-to-date `main`, set `version` in `package.json` to the new `x.y.z`. Android's `versionCode` follows from it. Open that change as a pull request, and wait for the maintainer to merge it.
2. Build the four files, as the README's [Ship](../../../README.md#ship) section lists, on a Mac with `vendor/` built by `bun run voxcpm`. The Android file needs `SIGNING_KEYSTORE` and `SIGNING_PASSWORD_FILE`; never print the password.
3. Smoke-test each file: open it from a scratch folder and reach the first screen. Under Wine for Windows when no PC is at hand, and on an emulator for Android.
4. Write the release notes. They start with `## What's new` and a bullet list in plain words for the person using the app. The app shows those bullets, newest release first.
5. Create the release: `gh release create vX.Y.Z <the four files> --title vX.Y.Z --notes-file <notes>`. The tag is `v` plus the version, or the updater won't see it.
6. Check that each asset has a `sha256:` digest with `gh release view vX.Y.Z --json assets`. The updater refuses an asset without one.
7. Check the update from the release before: an older build should find the new version and list its notes under **What's new**.
