---
name: open-pr
description: Commit, push and open or update a pull request with its validation written down, and follow its checks to green.
---

# Open a pull request

1. Work on a branch named for the change, such as `feat/whats-new` or `fix/setup-resume`, never on `main`.
2. Run `bun run check`, and [verify the change](../verify-change/SKILL.md).
3. Commit with a conventional subject, `type(scope): summary`, and a body that says why. The Git hooks run the checks and commitlint; never skip them.
4. Push, then open the pull request with `gh pr create`. Its title is a conventional subject too. Its body has these sections:
   - `## Why`: what the person using the app or working on it gains.
   - `## What changes`: one bullet per part, named by what it does.
   - `## Validation`: the commands and the runs, with their results.
   - `Unverified:`: what nothing you could run settled.
5. Wait for the Check and PR title workflows with `gh pr checks`. Fix a failure at its cause and push again.
6. Merge only when the person who owns the repository asks for it, with `gh pr merge --rebase --delete-branch`.
