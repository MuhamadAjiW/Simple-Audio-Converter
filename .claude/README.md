# The harness

What an agent is given when it works on this repository, and how to change it.

| Part   | Where                                               | When it applies                                   |
| ------ | --------------------------------------------------- | ------------------------------------------------- |
| Guide  | `AGENTS.md`. `CLAUDE.md` imports it.                | Every session                                     |
| Rules  | `.claude/rules/`                                    | When a file matching the rule's `paths` is opened |
| Skills | `.agents/skills/`. `.claude/skills` links to it.    | When a task matches a skill's description         |
| Agents | `.claude/agents/`                                   | When work is handed to one by name                |
| Hooks  | `.claude/hooks/`, wired in `.claude/settings.json`  | Before a write or a command, and after each edit  |
| Checks | `scripts/check-*.ts`, `biome.json` and `.githooks/` | `bun run check`, the Git hooks and CI             |

A tool that does not read `.claude/` still reaches the rules: the table at the top of `AGENTS.md` links each one.

## Rules

| Rule                        | Applies to                                     |
| --------------------------- | ---------------------------------------------- |
| [page](rules/page.md)       | `src/web/**`, `src/shared/**`                  |
| [server](rules/server.md)   | `src/main.ts`, `src/desktop/**`, `src/server/**`, `src/jobs/**` |
| [api](rules/api.md)         | `src/server/server.ts`, `src/shared/api.ts`, `src/web/**/*.ts` and `Server.kt` |
| [android](rules/android.md) | `android/**`                                   |

A rule holds what a check cannot see. It says what the reader is editing, then the few things that matter there.

## Skills

| Skill                                                       | For                                            |
| ----------------------------------------------------------- | ---------------------------------------------- |
| [fix-bug](../.agents/skills/fix-bug/SKILL.md)               | Reproducing, tracing and fixing a defect       |
| [verify-change](../.agents/skills/verify-change/SKILL.md)   | Proving a change in the running app, and its Manual QA |
| [write-flow](../.agents/skills/write-flow/SKILL.md)         | Writing or changing a flow test                |
| [open-pr](../.agents/skills/open-pr/SKILL.md)               | Committing, pushing and opening a draft pull request with its evidence |
| [release](../.agents/skills/release/SKILL.md)               | Publishing a version to GitHub Releases        |
| [capture-lesson](../.agents/skills/capture-lesson/SKILL.md) | Turning a mistake into a check or a rule       |

## Agents

| Agent                                    | Does                                                             |
| ---------------------------------------- | ---------------------------------------------------------------- |
| [code-reviewer](agents/code-reviewer.md) | Reviews a diff for defects, `/api` drift and unbacked claims     |
| [qa](agents/qa.md)                       | Walks a changed journey in the running app and reports each step with a screenshot |

An agent reviews work it did not write. It reports and changes nothing.

## Hooks

| Hook                                 | Runs                        | Does                                                                             |
| ------------------------------------ | --------------------------- | -------------------------------------------------------------------------------- |
| [rule-gate.ts](hooks/rule-gate.ts)   | Before a write or a command | Refuses a commit that skips the Git hooks, a merge, a push to `main`, and a dependency without an exact pin |
| [edit-check.ts](hooks/edit-check.ts) | After each edit             | Runs the checks that cover the edited file and reports a failure                 |

Both exit 0 on an error of their own, so a broken hook cannot stop work. A gate catches a habit; it is not a security boundary.

## Checks

| Command                 | Fails on                                                                                    |
| ----------------------- | ------------------------------------------------------------------------------------------- |
| `biome ci .`            | A lint finding or unformatted code in TypeScript, CSS, HTML, JSON or Markdown               |
| `bun run typecheck`     | A type error in `src/`, `scripts/`, `types/`, `test/` or `.claude/hooks/`                   |
| `bun run check:deps`    | A dependency without an exact version, or Bun not pinned in `packageManager`                |
| `bun run check:harness` | A malformed skill, rule or agent, a rule path that matches no file, a broken `.claude/skills` link, a Markdown link to a missing file or heading, or an image or video outside `assets/`, `docs/screenshots/` and Android's `res/` |
| `bun run check:flows`   | A test outside `test/flows/`, or a flow that sleeps, skips or finds an element by test id   |
| `bun run check:strings` | `src/web/i18n/en.json` out of date with the page's text, or a `t()` or `plural()` call whose English is not a string literal |
| `bun run check:android` | A Kotlin compile error or warning                                                           |

`bun run check` runs all of them. The pre-commit hook runs all but the Android compile, which it adds when Android files are staged. The commit-msg hook and CI run commitlint, and CI checks each PR title. CI also runs the flow suite, `bun run test:flows`.

## Changing the harness

- Prefer a check to a rule, and a rule to a line in `AGENTS.md`. [Capture a lesson](../.agents/skills/capture-lesson/SKILL.md) gives the order.
- A new rule, skill or agent gets a row in the tables above, and a rule also gets a row in `AGENTS.md`.
- Keep each file short and in the same voice as its neighbours.
