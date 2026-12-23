<p align="center">
  <img src="assets/wordmark-on-dark.png#gh-dark-mode-only" alt="Lacrax" height="56" />
  <img src="assets/wordmark-on-light.png#gh-light-mode-only" alt="Lacrax" height="56" />
</p>

<h3 align="center">The agent does the work. You place the last piece.</h3>

<p align="center">
  A desktop app that gathers in one inbox what your Claude Code agents need from you:<br />
  permissions, questions and reviews. Meanwhile, get on with your own work.
</p>

<p align="center">
  <a href="https://github.com/AronSoto/lacrax/releases"><img src="https://img.shields.io/github/v/release/AronSoto/lacrax?color=1a1c22" alt="Latest release" /></a>
  <a href="https://github.com/AronSoto/lacrax/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/AronSoto/lacrax/ci.yml?logo=github&label=CI" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0-1a1c22" alt="GPL-3.0" /></a>
</p>

<p align="center">
  <img src="assets/screenshots/inbox-dark.webp#gh-dark-mode-only" alt="The Lacrax inbox: three tasks that need an answer, two in progress and, on the right, a permission with the whole command and the buttons Permitir, Negar and Permitir siempre." />
  <img src="assets/screenshots/inbox-light.webp#gh-light-mode-only" alt="The Lacrax inbox in its light theme: three tasks that need an answer, two in progress and, on the right, a permission with the whole command and the buttons Permitir, Negar and Permitir siempre." />
</p>

## How it works

1. **You ask.** Write what you need or paste a screenshot. Pick a project and a model.
2. **It works on its own copy.** Each agent gets its own worktree and branch, so several at once never collide.
3. **It waits for you.** When it needs something, it shows up in your inbox. The others keep going.
4. **You decide.** Approve, answer or correct. The changes stay on their branch, ready to merge.

## Nothing important happens without you

- **No answer, no permission.** If you don't reply in time or something fails, the permission is denied.
- **Your folder is never touched.** Agents start from your last commit and work on copies.
- **It uses the Claude Code you already have**, with your own session and your own plan. Lacrax never reads or stores your credentials.
- **You can close the window.** Agents keep working, and the inbox catches up when you come back.
- **Your data stays on your machine.** No accounts, no telemetry. Claude Code still sends Anthropic what it needs to answer, as always.

## Install

You need Windows 11, [Git](https://git-scm.com/downloads/win) and [Claude Code](https://code.claude.com/docs/en/overview), signed in.

Download the installer from the [latest release](https://github.com/AronSoto/lacrax/releases) and open it. It asks for no administrator rights. It is not signed for Windows yet, so you will see an unknown publisher warning: [SECURITY.md](SECURITY.md) says how to check that the file came from this repository.

Lacrax is just getting started. The interface is in Spanish for now, and Mac and Linux come later.

## Development

```bash
pnpm install
pnpm tauri dev
pnpm check
```

What to install and how to propose a change is in [CONTRIBUTING.md](CONTRIBUTING.md). The layout and the rules of the code are in [AGENTS.md](AGENTS.md).

## License

The code is [GPL-3.0](LICENSE): use it, change it and share it, and if you distribute a modified version, publish its code under the same license. The name Lacrax and its logo are not part of it: a modified version needs its own.

Lacrax is an independent project. Claude and Claude Code are trademarks of Anthropic, which neither takes part in it nor endorses it.
