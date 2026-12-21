---
description: The desktop server, its jobs and workers, and the code they run.
paths:
  - "src/main.ts"
  - "src/desktop/**"
  - "src/server/**"
  - "src/jobs/**"
  - "src/shared/audio.ts"
---

# The desktop app

You are editing code that runs under Bun on Windows, macOS and Linux, inside one compiled executable. The page in `src/web/` is the exception; [the page rule](page.md) covers it.

- Parse what arrives from the page, a file or the network at the edge, the way `parseSettings` does, and trust the parsed type after that.
- Paths come from `src/desktop/paths.ts`. A compiled executable reads its own modules from Bun's virtual file system, so a path next to a source file only holds in development.
- One job runs at a time. A job runs in its own process and writes its result as a WAV file, so a crash or an out-of-memory in a model leaves the server up.
- A failure the person can act on reaches the page as a short message that says what to do. A failure they can't act on says what failed.
- Code that differs by system branches on `process.platform` in one place, and the other systems keep working.
- `android/.../core/` mirrors `src/jobs/convert/`, `src/jobs/clean/` and `src/shared/audio.ts`. A fix to the numbers on one side is checked against the other.
- A download is pinned by SHA-256 and size, resumes from its part, and is checked before it is used.
