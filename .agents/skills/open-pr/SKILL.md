---
name: open-pr
description: Commit, push and open or update a pull request as a draft with its Manual QA evidence attached, and follow its checks to green.
---

# Open a pull request

1. Work on a branch named for the change, such as `feat/whats-new` or `fix/setup-resume`, never on `main`.
2. Run `bun run check`, and [verify the change](../verify-change/SKILL.md), with its Manual QA when the change is one a person sees or does.
3. Before committing, read the staged files for screenshots, videos and reports. They stay in `test-results/`.
4. Commit with a conventional subject, `type(scope): summary`, and a body that says why. The Git hooks run the checks and commitlint; never skip them.
5. Push, then open the pull request as a draft with `gh pr create --draft --body-file <body.md>`. Its title is a conventional subject too. Its body follows [the template](../../../.github/pull_request_template.md):
   - `## Why`: what the person using the app or working on it gains.
   - `## What changes`: one bullet per part, named by what it does.
   - `## Validation`: the checks, then `### Manual QA` with its setup, each step's expected and observed result, the evidence and the gaps.
   - Keep the body file outside the repository.
6. Attach the evidence with `gh pr edit <number> --body-file <body.md> --attach <absolute path>`, as [Manual QA](../verify-change/SKILL.md#manual-qa) says. Open each attachment's URL and read the saved body.
7. Wait for the Check and PR title workflows with `gh pr checks`. Fix a failure at its cause and push again.
8. Stop once the checks pass on the latest commit and the Manual QA section is complete, and report the link, the commit checked and any gap. The PR stays a draft. The maintainer marks it ready and merges it; an agent does neither.
