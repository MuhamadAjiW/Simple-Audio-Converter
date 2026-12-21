---
name: fix-bug
description: Reproduce, trace and fix a defect in the desktop app, the Android app, the page or the build, with evidence from the running app.
---

# Fix a bug

1. Reproduce it on the surface where it was reported: the desktop window, the browser with `bun run dev --browser`, the Android app, or a bundle. Write down the exact steps and what happened.
2. Find the first place the app went wrong. Read the server's answer with `curl http://127.0.0.1:47860/api/...`, the job's stderr, or `adb logcat` on Android, before you read code.
3. When a flow can drive those steps, [write the flow](../write-flow/SKILL.md) and watch it fail before the fix.
4. Fix it there. A guard on a later step is a fix only when the state it handles is one the app can reach on purpose.
5. Look for the same defect on the other platform. Most `/api` behaviour exists twice, in `src/server/server.ts` and `Server.kt`.
6. Repeat the steps from 1 and show the fixed result. Then [verify the change](../verify-change/SKILL.md).
7. When the cause was a mistake a rule or a check could have caught, [capture the lesson](../capture-lesson/SKILL.md).
