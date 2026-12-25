# Review instructions

What a review of this repository looks for. [AGENTS.md](AGENTS.md) holds the rules every change keeps; this file says which mistakes matter most, and which are already known.

## Important

A finding is Important when someone using Lacrax would lose work, control or trust:

- Something runs without permission, a permission grants itself, or a failure ends in "allowed".
- A task is lost, starts without its instruction or shows a status that is not the real one.
- The original checkout, another branch or another task's worktree is touched.
- Lacrax reads or stores a credential, or sends something off the machine.
- A text, path or command that comes from an agent is interpreted instead of shown.
- The person approves something other than what they saw.

Everything else is a Nit, style and naming included. Report five Nits at most.

## Ask of every change

- **What if Lacrax closes right there?** And when it opens again?
- **And with two tasks at once?** Same project, same title, same second.
- **What if the file is half written, or the process is already dead?**
- **Does the test fail without the fix?** And does it clean up the processes and folders it created?

## Evidence

A claim about behavior names the file, the line, and an input that shows it.

## Skip

What CI already checks (types, lint, format, clippy, comments), `Cargo.lock`, `pnpm-lock.yaml`, and changelog entries already published.

## Known and accepted

- The copy of a closed task stays in `~/.lacrax/worktrees`, with its `.env` files, while something has it open or there is another repository inside. It is tried again on the next close and the next start.
- Clicking a Windows notification opens its task only while it is on screen, not later from the notification center.
- Every turn of a very long conversation is in the page, although only what is in sight is laid out.
- The installer is not signed: Windows warns about an unknown publisher.
