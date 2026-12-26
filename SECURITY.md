# Security Policy

## Supported versions

Lacrax is pre-1.0: only the latest published `0.x` release receives security fixes.

## Reporting a vulnerability

Please do **not** open a public issue. Use [GitHub private vulnerability reporting](https://github.com/Lacraxx/lacrax/security/advisories/new) and include the version, the steps and the impact as you understand it.

## What counts as a vulnerability

Lacrax's promise in one line: **an agent does nothing that asks for permission until you allow it**. Whatever breaks it is a vulnerability:

- An action that runs with no answer, after a denial or after an error.
- A permission granted for something other than what was shown.
- A change in a folder that you attached without you allowing it.
- Text from an agent that manages to run code in the Lacrax window.
- Another program that can answer a permission from outside your Windows account.
- A git hook written by an agent that runs because of Lacrax, which turns hooks off in every git command of its own.
- A hook or a server of one of your agents that runs without you having approved it, or that changed after you did.
- A file of an agent that lets it act without asking, and that Lacrax does not refuse.
- Work of an agent that reaches your folder without you pressing Merge, or that writes over something of yours there.
- Something of a task that reaches GitHub without you pressing Create PR or Upload, or that is not what the window showed before you pressed it.

What Claude Code or Codex allows through its own settings, without asking, does not go through Lacrax. Codex is told to ask every time, also for the tools that you let pass in your own Codex, and Lacrax answers in your place only the commands that plainly read files of the copy, the skills of the agent that does the task or what you attached to it. The plugins and apps of Codex are off in the tasks of Lacrax, because some run code without asking.

The agents you put together are plugins of Claude Code, and they work with Codex too: there they bring their instructions, their skills and their servers, and their hooks and helpers do not run. The AI that builds one has no tools: it answers with a proposal, and Lacrax writes its files only after you press Create or Apply. Their skills cannot carry anything that grants tools or runs commands. Hooks and servers do run on their own, so you see what they run before saying yes, and if a file of theirs changes, that agent takes no more tasks until you approve it again. Approve one as you would a program: a hook that runs the tests of a project also runs what an agent wrote in them.

## Your data

- Lacrax never asks for, reads or stores your Claude or Codex credentials. It uses the Claude Code and the Codex you already have installed, each with its own session.
- When the session of an AI ends, you sign in again in its own window. Then Lacrax sends, once, the messages that had not got through. When you press Update in Your AIs, it runs `claude update`: Claude Code brings its own new version from Anthropic.
- What an agent reads goes to the company of its AI, through its own program and as always: Anthropic with Claude Code, OpenAI with Codex.
- A chat with no project works in an empty folder of its own, in `~/.lacrax/chats`, and asks before writing there or anywhere else, like any task. To give a conversation its title, the first messages you wrote in it are sent once more to the AI that has it, in a request that uses no tools.
- What you attach is yours to choose. A file is copied to `~/.lacrax` with its message, and the agent reads that copy. A folder is not copied: its agent can read all of it without asking, for as long as the conversation lasts, and has to ask to change anything there.
- What you write to an agent while it works waits in `~/.lacrax` until it reads it, after the action it is on or when it ends. It never answers a permission: what you send while one waits denies it, and the box says so before.
- Tasks, conversations, what you attach and your agents stay on your machine, in `~/.lacrax`. Deleting a conversation removes from there what was said, what you attached to it and, in a chat, the files it wrote. Removing a project from Lacrax leaves its folder, its branches and what was said in its tasks, which are back if you add it again, and forgets the commands that you always allow in it. Claude Code and Codex keep a history of their own, which Lacrax does not touch. Building an agent, or asking for a change in it, sends to the AI you choose for that its files, what was said about it, and what you attached: the text of a file, an image, and of a folder only its README, its `CLAUDE.md` or `AGENTS.md` and the names of what is in it, never through a link. That AI has no tools: it opens nothing by itself. Deleting an agent removes from `~/.lacrax` its files and what you attached to build it; the tasks it did keep the copy they worked with. There are no accounts, no telemetry and no server of ours.
- The copy of each task gets the `.env` files of your project, only where git ignores them. They stay in `~/.lacrax/worktrees` until the task is closed, and the agent reads them without asking, as Claude Code does in your folder.
- Your code leaves your machine through Lacrax in one case: when you create a PR for a task, or upload new work to it. The window says before which branch goes, to which repository, with what words and whether anyone can read it. It uploads only that branch, never over what is already there, and stops if a commit holds a `.env` file that git ignores.
- For that it uses [GitHub CLI](https://cli.github.com), with the session you opened in it: git asks it for the password by itself, and Lacrax never sees it. When you open a closed task of a project that is on GitHub, or Settings, Connections, it asks GitHub CLI whose session it has and, if the task has a PR, whether it is still open. Without GitHub CLI, everything else works the same.
- Settings, General, can copy a diagnosis to paste in an issue: versions, how many projects and tasks there are, and the kind and time of the latest problems. It shows you the whole text first, leaves out the details that could name a folder, and sends nothing by itself.
- To know if there is a new version, Lacrax reads a file from GitHub Releases when it opens and every six hours. It sends nothing about you or your tasks, and it can be turned off in Settings, General.

## Downloads

- Installers are built by GitHub Actions from the tagged commit, and published only in [Releases](https://github.com/Lacraxx/lacrax/releases).
- Each release brings a `SHA256SUMS.txt` written by the same run that built the installer. To check a download, open PowerShell in its folder: `Get-FileHash .\Lacrax_*_x64-setup.exe` has to give the same number.
- An update is installed only if it carries our signature for that exact version. A changed file, or an old one announced as new, is refused.
- They are not signed for Windows yet, so you will see the unknown publisher warning.
