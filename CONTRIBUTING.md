# Contributing

Thanks for helping with Simple Audio Converter. Bug reports, ideas and pull requests are all welcome.

## Report a bug or suggest a change

- Search the [issues](https://github.com/MuhamadAjiW/Simple-Audio-Converter/issues) first. Add what you know to an open one rather than opening a second.
- Open a [new issue](https://github.com/MuhamadAjiW/Simple-Audio-Converter/issues/new/choose) with the bug report or the feature request form.
- Give the version from the help popup, your system and the steps that show the problem.
- Don't attach a recording of someone who hasn't agreed to it. Describe the sound, or record yourself.
- Report a security problem privately, as [SECURITY.md](SECURITY.md) says, not in an issue.

## Before you write code

- For anything larger than a small fix, open an issue first, so we agree on the change before you spend time on it.
- [Build from source](README.md#build-from-source) says how to install, run and bundle the app.
- [`AGENTS.md`](AGENTS.md) is the guide to the code: its structure, its boundaries and how it is checked. It is written for people and coding agents alike.

## Make the change

1. Fork the repository and branch from `main`, with a name for the change, such as `fix/setup-resume`.
2. Keep each pull request to one change. A refactor and a feature go in separate pull requests.
3. Write commit subjects as `type(scope): summary` or `type: summary`, such as `fix(android): keep the seed after a restart`. The commit-msg hook checks it.
4. Run `bun run check` and `bun run test:flows`. Both must pass, and CI runs them again.
5. A change someone using the app would notice updates the README in the same pull request.
6. A change to an `/api` route or field changes both servers: `src/server/server.ts` and Android's `Server.kt`.

## Open the pull request

- Fill in the template: why, what changes, how you checked it, and what you could not check.
- For a change someone using the app would see or do, fill in **Manual QA**: the steps you took, what you expected and what you saw, with a screenshot of each, in both themes when colours change. Add a short video when a still cannot show it, such as progress or a cancel. Upload them in the pull request; don't commit them.
- CI must pass before review. Fix a failure at its cause and push again.
- The maintainer reviews every pull request and is the only one who merges.

## License

By contributing, you agree that your contribution is licensed under the [Apache License 2.0](LICENSE), as section 5 of the license says.
