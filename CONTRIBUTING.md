# Contributing to Lacrax

Thanks for your interest! Lacrax is in early development (`0.x`) and maintained by one person, so anything can change between versions.

## Before you start

- **Bugs**: open an issue with the steps to repeat it and your versions of Lacrax, Windows and Claude Code.
- **Features**: open an issue first. Lacrax does few things on purpose, and a quick discussion saves you from building something that won't be merged.
- **Code**: for now, only after talking about it in an issue.
- **Security issues**: please do **not** open a public issue; see [SECURITY.md](SECURITY.md).

## Development setup

You need Windows 11, [Node](https://nodejs.org) 22.12 or newer, [pnpm](https://pnpm.io), [Rust](https://rustup.rs) and the [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with the C++ desktop workload.

```bash
git clone https://github.com/Lacraxx/lacrax
cd lacrax
pnpm install
pnpm tauri dev
```

The first build takes several minutes.

## Pull requests

- Target the `develop` branch.
- The title says one thing, with its kind first: `[Fix]: Agents lose permissions after an update`. The kinds are `[Feat]`, `[Fix]`, `[Doc]`, `[Test]` and `[Chore]`.
- `pnpm check` passes: it is what CI runs. CI also reads the licenses of the Rust packages (`src-tauri/deny.toml`), and installs Lacrax and uses it (`pnpm test:app`, with Lacrax closed).
- **Every behavior change needs a test.**
- **A new text is written in English, where it is used**: `pnpm texts` extracts it, and its Spanish goes in `locales/es.json`. If you do not speak Spanish, say so in the pull request and we translate it.
- **Don't bump the version or edit the changelog**: only the commit of a release does, and CI refuses it in a pull request.
- Using a coding agent? [AGENTS.md](AGENTS.md) holds the commands, the layout and the rules a change keeps.

By contributing you agree that your code is published under the project's [GPL-3.0](LICENSE) license.
