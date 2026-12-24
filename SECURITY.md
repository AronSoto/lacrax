# Security Policy

## Supported versions

Lacrax is pre-1.0: only the latest published `0.x` release receives security fixes.

## Reporting a vulnerability

Please do **not** open a public issue. Use [GitHub private vulnerability reporting](https://github.com/AronSoto/lacrax/security/advisories/new) and include the version, the steps and the impact as you understand it.

## What counts as a vulnerability

Lacrax's promise in one line: **an agent does nothing that asks for permission until you allow it**. Whatever breaks it is a vulnerability:

- An action that runs with no answer, after a denial or after an error.
- A permission granted for something other than what was shown.
- Text from an agent that manages to run code in the Lacrax window.
- Another program that can answer a permission from outside your Windows account.

What Claude Code allows through its own settings, without asking, does not go through Lacrax.

## Your data

- Lacrax never asks for, reads or stores your Claude credentials. It uses the Claude Code you already have installed.
- Tasks, conversations and images stay on your machine, in `~/.lacrax`. There are no accounts, no telemetry and no server of ours.
- The copy of each task gets the `.env` files of your project, only where git ignores them. They stay in `~/.lacrax/worktrees` until the task is closed, and the agent reads them without asking, as Claude Code does in your folder.
- To know if there is a new version, Lacrax reads a file from GitHub Releases when it opens and every six hours. It sends nothing about you or your tasks, and it can be turned off in Settings, General.

## Downloads

- Installers are built by GitHub Actions from the tagged commit, and published only in [Releases](https://github.com/AronSoto/lacrax/releases).
- An update is installed only if it carries our signature for that exact version. A changed file, or an old one announced as new, is refused.
- Each one carries signed build provenance. Check it with `gh attestation verify Lacrax_X.Y.Z_x64-setup.exe --repo AronSoto/lacrax`.
- They are not signed for Windows yet, so you will see the unknown publisher warning.
