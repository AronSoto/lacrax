<p align="center">
  <img src="assets/wordmark-on-dark.png#gh-dark-mode-only" alt="Lacrax" height="56" />
  <img src="assets/wordmark-on-light.png#gh-light-mode-only" alt="Lacrax" height="56" />
</p>

<h3 align="center">The agent does the work. You place the last piece.</h3>

<p align="center">
  A desktop app that gathers in one place what your Claude Code and Codex agents need from you:<br />
  permissions, questions and reviews. Meanwhile, get on with your own work.
</p>

<p align="center">
  <a href="https://github.com/Lacraxx/lacrax/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Lacraxx/lacrax/ci.yml?logo=github&label=CI" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0-1a1c22" alt="GPL-3.0" /></a>
  <img src="https://img.shields.io/badge/Windows-11-1a1c22" alt="Windows 11" />
</p>

<p align="center">
  <img src="assets/screenshots/task-dark.webp#gh-dark-mode-only" alt="Lacrax: on the left, the agents, the projects with their tasks and the chats, with an orange square on each one that waits. Next to them, an open task with its permission: the whole command and the buttons Allow, Deny and Always allow." />
  <img src="assets/screenshots/task-light.webp#gh-light-mode-only" alt="Lacrax in its light theme: on the left, the agents, the projects with their tasks and the chats, with an orange square on each one that waits. Next to them, an open task with its permission: the whole command and the buttons Allow, Deny and Always allow." />
</p>

## How it works

1. **You ask.** Write what you need, attach files or a folder, and pick an AI and a model, or an agent of your own. With no project it is a chat. With one, it is a task.
   - An agent is your AI, working your way: you say what you want it for, your AI builds it, and nothing of it is created or changed until you say yes.
2. **A task works on its own copy.** Each agent gets its own worktree and branch, so several at once never collide. When you close the task, its work stays in the branch and the copy is deleted.
3. **It waits for you.** When it needs something, its task is marked wherever you are in Lacrax. The others keep going.
4. **You decide.** Approve, answer or correct in the chat itself, also while it works, and the next one that waits is one press away.
5. **You keep it or not.** Merge its changes into your branch, ready for you to read and commit, create a PR on GitHub, or discard them.

## Nothing important happens without you

- **No answer, no permission.** If you don't reply in time or something fails, the permission is denied.
- **Your folder changes only when you say so.** Agents work on copies, with your last commit and your `.env` files. Merging is yours to press: it never mixes with changes you have not committed, nor makes the commit for you.
- **It uses the Claude Code and the Codex you already have**, each with your own session and your own plan, and one of them is enough. Lacrax never reads or stores their credentials.
- **You can close the window.** Lacrax stays next to the clock, your agents keep working and it lets you know when one needs you. Quitting stops them, after asking you, and you can resume them later.
- **It updates without getting in your way.** A new version comes while you work and goes in when you close the window or press Restart. Your agents keep working.
- **Your data stays on your machine.** No accounts, no telemetry. Each AI still sends its own company what it needs to answer, as always: Claude Code to Anthropic, and Codex to OpenAI. A PR goes to GitHub only when you create it, after showing you where and with what words.

## Install

You need Windows 11, [Git](https://git-scm.com/downloads/win) and, signed in, [Claude Code](https://code.claude.com/docs/en/overview) or [Codex](https://developers.openai.com/codex). To create PRs, also [GitHub CLI](https://cli.github.com).

Download the installer from the [latest release](https://github.com/Lacraxx/lacrax/releases) and open it. It asks for no administrator rights. It is not signed for Windows yet, so you will see an unknown publisher warning: [SECURITY.md](SECURITY.md) says how to check that the file came from this repository.

Lacrax is just getting started. It speaks English and Spanish, and Mac and Linux come later.

## Light on your machine

<p align="center">
  <img src="https://img.shields.io/badge/installer-%3C%204%20MB-3fb950" alt="Installer under 4 MB" />
  <img src="https://img.shields.io/badge/opens%20in-~1%20s-3fb950" alt="Opens in about one second" />
  <img src="https://img.shields.io/badge/memory-~100%20MB-3fb950" alt="About 100 MB of memory" />
  <img src="https://img.shields.io/badge/telemetry-none-3fb950" alt="No telemetry" />
</p>

Measured on a Windows 11 laptop with an Intel Core 7 240H, by `node scripts/measure-app.mjs`. The memory includes the Windows web view that draws the interface, but not the agents: each one is a Claude Code or a Codex of its own, and takes what they take.

## Development

<p align="center">
  <img src="https://img.shields.io/badge/Tauri%202-1B2A2F?logo=tauri&logoColor=24C8DB" alt="Tauri 2" />
  <img src="https://img.shields.io/badge/Rust-2B1A16?logo=rust&logoColor=F74C00" alt="Rust" />
  <img src="https://img.shields.io/badge/React-20232A?logo=react&logoColor=61DAFB" alt="React" />
  <img src="https://img.shields.io/badge/TypeScript-1B2733?logo=typescript&logoColor=3178C6" alt="TypeScript" />
  <img src="https://img.shields.io/badge/SQLite-14222B?logo=sqlite&logoColor=74B9E0" alt="SQLite" />
</p>

```bash
pnpm install
pnpm tauri dev
pnpm check
```

What to install and how to propose a change is in [CONTRIBUTING.md](CONTRIBUTING.md). The layout and the rules of the code are in [AGENTS.md](AGENTS.md). [ACCESSIBILITY.md](ACCESSIBILITY.md) says what works today with the keyboard alone, and what is missing.

## License

The code is [GPL-3.0](LICENSE): use it, change it and share it, and if you distribute a modified version, publish its code under the same license. The name Lacrax and its logo are not part of it: a modified version needs its own. [What you can do with them](TRADEMARK.md).

Lacrax is an independent project. Claude and Claude Code are trademarks of Anthropic, and Codex is a product of OpenAI: neither company takes part in it nor endorses it.
