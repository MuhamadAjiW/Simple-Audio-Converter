---
description: The /api contract that the page, the desktop server and the Android server share.
paths:
  - "src/server/server.ts"
  - "src/server/setup.ts"
  - "src/server/update.ts"
  - "src/jobs/runner.ts"
  - "src/shared/api.ts"
  - "src/web/**/*.ts"
  - "android/app/src/main/kotlin/**/Server.kt"
  - "android/app/src/main/kotlin/**/Jobs.kt"
  - "android/app/src/main/kotlin/**/Setup.kt"
  - "android/app/src/main/kotlin/**/Updater.kt"
  - "android/app/src/main/kotlin/**/Http.kt"
  - "android/app/src/main/kotlin/**/MainActivity.kt"
---

# The /api contract

You are editing one side of `/api`. The page calls it, and two servers answer it: `src/server/server.ts` on the desktop and `Server.kt` on Android. `src/shared/api.ts` holds the types of its answers.

- A new route, a removed route, a renamed field or a changed status code changes both servers and the page in the same pull request.
- Both servers answer `/api` only to the app's own page: a `Host` of `127.0.0.1` or `localhost` on the app's port, and no `Origin` from another site. Wrap a new desktop handler in `own()`; Android checks in `handle()`.
- A field the page reads is present in both servers' answers, with the same name and the same type.
- A behaviour one platform lacks still answers on that platform, in a way the page can show, such as `install: "android"` beside `install: "restart"`.
- `POST /api/save` exists only on Android. A script that `MainActivity.kt` adds to the page catches its download links and posts the file there, since a WebView does not download a `blob:` link. On the desktop the page's links download as they are.
- Check a route by calling it on both servers when you can: `curl` on the desktop, and `adb forward` with `curl` on an emulator.
