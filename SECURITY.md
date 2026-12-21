# Security policy

## Supported versions

Only the latest release gets security fixes. The help popup checks for updates, and every release is on the [Releases page](https://github.com/MuhamadAjiW/Simple-Audio-Converter/releases).

## Report a vulnerability

Report it privately, not in a public issue:

1. Open the repository's **Security** tab and choose **Report a vulnerability**, or go straight to [the private report form](https://github.com/MuhamadAjiW/Simple-Audio-Converter/security/advisories/new).
2. Give the app version, your system, what an attacker could do, and the steps or a proof of concept that show it.

The maintainer works on the fix in a private advisory with you, publishes it with the release that fixes it, and credits you there unless you would rather not be named.

## In scope

- **Updates:** an update that installs without matching GitHub's SHA-256 digest for it, or from anywhere other than this repository's releases.
- **Model downloads:** a model file the app uses without matching the SHA-256 pinned in `src/server/models.json`.
- **The local server:** another program, website or device reaching `/api` in a way that does harm. The server listens only on `127.0.0.1`.
- **Files:** the app reading or writing outside its own folders and the files you choose.

## Out of scope

- What people do with the voices they make. The README's [Use it responsibly](README.md#use-it-responsibly) section covers that.
- A flaw in a model or a third-party library itself. Report it to that project; a fix that needs a new version here is in scope.
- An attack that needs someone who can already run programs as you on your device.
