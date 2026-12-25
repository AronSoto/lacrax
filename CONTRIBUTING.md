# Contributing to Lacrax

Thanks for your interest! Lacrax is in early development (`0.x`) and maintained by one person, so anything can change between versions.

## Before you start

- **Bugs**: open an issue with the steps to repeat it and the diagnosis that Lacrax writes for you, in Settings, General, "Copy a diagnosis". It says your versions and the latest problems, and nothing about your code.
- **Features**: open an issue first. Lacrax does few things on purpose, and a quick discussion saves you from building something that won't be merged.
- **Code**: for now, only after talking about it in an issue.
- **Barriers**: if something is hard to use with the keyboard, a screen reader or any other help, there is a form for it. [ACCESSIBILITY.md](ACCESSIBILITY.md) says what works today and what is missing.
- **Security issues**: please do **not** open a public issue; see [SECURITY.md](SECURITY.md).

Whoever takes part follows the [Code of Conduct](CODE_OF_CONDUCT.md), which also says how to report a problem in private.

## Development setup

You need [Git](https://git-scm.com), [Node](https://nodejs.org) 22.12 or newer, [pnpm](https://pnpm.io), [Rust](https://rustup.rs) and what your system compiles with:

- **Windows 11**: the [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with the C++ desktop workload.
- **Ubuntu 24.04**: `sudo apt install $(cat scripts/linux/packages.txt)`, inside the repository.
- **macOS**: the command line tools of Xcode, with `xcode-select --install`.

```bash
git clone https://github.com/Lacraxx/lacrax
cd lacrax
pnpm install
pnpm tauri dev
```

The first build takes several minutes.

Lacrax is only published for Windows. On Linux and macOS, CI builds it, runs the Rust suite and opens the window once, and that is all that has been tried there: expect rough edges. `pnpm test:app` only works on Windows, and there are no notifications on macOS yet. To run clippy and the Rust suite on Linux from another system, `pnpm test:linux` does it with Docker.

## Pull requests

- Target the `develop` branch.
- The title says one thing, with its kind first: `[Fix]: Agents lose permissions after an update`. The kinds are `[Feat]`, `[Fix]`, `[Doc]`, `[Test]` and `[Chore]`.
- `pnpm check` passes: it is what CI runs. CI also reads the licenses of the Rust packages (`src-tauri/deny.toml`), and installs Lacrax and uses it (`pnpm test:app`, with Lacrax closed).
- **Every behavior change needs a test.**
- **A new text is written in English, where it is used**: `pnpm texts` extracts it, and its Spanish goes in `locales/es.json`. If you do not speak Spanish, say so in the pull request and we translate it.
- **Don't bump the version or edit the changelog**: only the commit of a release does, and CI refuses it in a pull request.
- Using a coding agent? [AGENTS.md](AGENTS.md) holds the commands, the layout and the rules a change keeps.

By contributing you agree that your code is published under the project's [GPL-3.0](LICENSE) license. The name and the logo are not part of it: [TRADEMARK.md](TRADEMARK.md).
