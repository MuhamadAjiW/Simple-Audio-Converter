---
name: capture-lesson
description: Turn a correction, a review finding or a repeated mistake into a check, a rule or a line in the guide, so it is not made again.
---

# Capture a lesson

1. State the mistake in one sentence: what was done, and what should have been done.
2. Put it in the strongest place that can hold it, in this order:
   - **A check** in `scripts/check-*.ts` or `biome.json`, when a program can see the mistake.
   - **A flow** in `test/flows/`, when a person using the app would see the mistake.
   - **A hook** in `.claude/hooks/`, when the mistake is an action an agent takes.
   - **A rule** in `.claude/rules/`, when it applies to a set of files and needs judgment.
   - **A skill step**, when it belongs to one task.
   - **`AGENTS.md`**, when it applies everywhere.
3. Write it as the fact or the step, not the story of how it was found.
4. Run `bun run check`, and ship it as its own pull request with a `chore(harness):` subject.
