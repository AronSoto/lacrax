# Lacrax

A desktop app to run coding agents: each one works on its own copy, and the person is told what needs an answer. Tauri 2 and Rust behind, React and TypeScript in front, SQLite for the history. Published only for Windows for now: on Linux and macOS it builds and passes its tests, with less. Human contributors: [CONTRIBUTING.md](CONTRIBUTING.md) says the same in fewer words.

## Commands

```bash
pnpm install
pnpm tauri dev                 # the app, in development
pnpm check                     # everything CI asks for
pnpm check --fast              # its half without compiling Rust, in seconds
pnpm check --rust              # its other half: clippy and the suite
pnpm typecheck                 # TypeScript 7 native (tsc)
pnpm lint                      # eslint
pnpm lint:rust                 # clippy, warnings are errors
pnpm texts                     # extracts the new texts of the interface into locales/
pnpm types                     # writes src/lib/backend.ts from the types of Rust
pnpm format                    # prettier and cargo fmt; CI runs pnpm format:check
pnpm test                      # the interface and the scripts, with Vitest
pnpm test src/app              # one folder or file
pnpm test:rust                 # the Rust suite
pnpm test:rust many_at_once    # one test
pnpm test:linux                # clippy and the Rust suite on Linux, in Docker
pnpm test:app                  # Windows only: builds Lacrax and uses its window from start to end, in minutes
pnpm tauri build               # the installer, in src-tauri/target/release/bundle/nsis
node scripts/version.mjs       # the version, and whether every file agrees
```

- The Rust suite runs against a fake Claude, a fake Codex and a fake GitHub CLI (`src-tauri/tests/support`): no network and no plan spent.
- The interface runs against a fake backend (`src/test/backend.ts`). A test sits next to its file, as `*.test.ts`, and uses the window as a person does: it looks for what is read and presses it.
- `LACRAX_HOME` moves the data folder (`~/.lacrax` by default). Always set it when trying the app, so the real tasks stay out of it.
- `pnpm tauri dev` kills running agents when it restarts the app. That they outlive the window is checked with `lacrax.exe` opened on its own.

## Layout

- `src/`: the interface. A file of another folder is brought from the top, as `@lacrax/utils/tasks`, never with `../`.
  - `app/`: the shell of the window, the cover it opens with (`cover.ts`), and how everything it knows is put together (`useAppState`). Nobody else brings anything from here.
  - `state/`: what every screen reads and asks for: the context (`useApp`), what a new chat or task starts with (`useNewTask`), and how the menu of something opens and its name is changed (`useItemMenu`, `useNaming`).
  - `features/`: one folder per part of the product (`home`, where Lacrax opens, `task`, `agents`, `projects`, `chats`, `ais`, `settings`, `shell`, `tray`, and `menu`, what can be done with an agent, a project, a task or a chat). One with many files has a folder for each job, like `task/decide`. A piece starts here, and moves to `components/` when a second feature uses it.
  - `components/`: the pieces of Lacrax that more than one feature uses. `write/`: the box where the person writes and its menus, like the one where something new begins (`StartBox`), the same at the start, in a project and in an agent. `talk/`: the conversation, with what waits at its end (`Thread`). `who/`: the face of who does a task. `page/`: what a page is made of, like the panel on its right (`Aside`) and what is asked before losing something (`ConfirmDialog`). `components/ui/`: the primitives (`Button`, `Dialog`, `Popover`, `Skeleton`), which know nothing of Lacrax. How something opens, folds or arrives is written there once.
  - `hooks/`: one per file. `utils/`: what only calculates, without React: how tasks, their order in a list (`lists.ts`), agents, the turns of a conversation, notices, AIs, problems and dates read.
  - `main.tsx` opens the window, from `index.html`. `menu.tsx` opens the menu next to the clock, from `menu.html`: another window, which only paints the words that the first one writes (`app/useTray.ts`).
  - `lib/`: `api.ts` (the only door to the backend), `backend.ts` (what crosses it, written by `pnpm types`), the language (`i18n.ts`), the glass sphere of each AI (`orbs.ts` and its shader, `orb.frag`) and the face of each agent (`faces.ts`). `test/`: what the tests share.
  - Styles live next to their component, in `Name.module.css`. `styles/` is what belongs to everybody: `tokens.css` (every color, size and duration), `base.css` (elements, never a class), `utils.css` (the few classes many files write) and `cover.css`.
- `src-tauri/src/`: the backend, one folder per job. `lib.rs` starts it and lists its commands.
  - `engine/` creates tasks, watches their processes and decides their status. It knows nothing of the window. `turns.rs`: what the person asks for. `chats.rs`: a chat, which is a task with no project and a folder of its own, the name its AI gives to a conversation, and deleting one. `watch.rs`: the watcher, and what it starts. `conversation.rs`: what was said. `said.rs`: what the person writes while an agent works, which it reads between two steps or when it ends. `attached.rs`: the images, files and folders that go with a message. `projects.rs`: the projects, that come in, change their name and go. `copies.rs`: closing a task, whose work goes to its branch and whose copy goes away, and merging or discarding that work. `pulls.rs`: publishing it as a PR. `agents.rs`: the agents of the person, which an AI builds from what it is told in `building.md`, and the tasks that are kept to repeat. `building.rs`: what is seen of one while its AI writes it, and what the person gives to build it. `helper.rs`: the copy of the program that serves the agents while they work.
  - `ai/`: what every AI has in common, and `Ai`, which hands each job to the folder of the one that does the task: the account and its limits, reading what it says (`reader.rs`), the folder of a turn and the name of each of its files (`run.rs`), permissions left on disk and answered from there, what the person said meanwhile, left there too (`said.rs`), the title of a conversation, and opening and stopping its process.
  - `claude/` is the only place that knows Claude Code: `cli.rs` launches it, `events.rs` reads what it says, `account.rs` asks it for the account, its models and what is used of the plan, `permissions.rs` is the permission hook, which is the program itself: `lacrax.exe permission ...`, `told.rs` the one that brings what the person wrote meanwhile: `lacrax.exe told ...`, `plugin.rs` is what fits in an agent and what is refused in it, and `pieces.rs` reads an agent or a project piece by piece.
  - `codex/` is the only place that knows Codex. `bridge.rs` is the program that stays with each turn, `lacrax.exe codex ...`: it speaks with the app server of Codex (`server.rs`) and takes every permission to the person. `servers.rs`: the servers of a turn, of the person and of its agent, which always ask. `reads.rs` is the short list of commands that only read the copy, or the skills of the agent, and do not wait.
  - `git/`: the copies (`copies.rs`), what an agent did in them (`work.rs`), taking it to the folder of the person (`merge.rs`) and to GitHub (`push.rs`). It never runs a hook: an agent could have written it.
  - `github.rs`: what is asked to GitHub CLI: whose session it has, where a PR would go, and creating it.
  - `db/`: the history. `records.rs` is what it keeps, `agents.rs` the part of the agents, `key.rs` what it keeps by its name, and `history.rs` opens it and brings an old one up to date.
  - `desktop/`: the window and the system. `commands.rs`: what the window can ask for, the other half of `src/lib/api.ts`. `contract.rs`: the types the window shares, only for the tests. `window.rs`: how the window opens, and where the person left it. `closing.rs`: closing the window, which leaves Lacrax next to the clock, and quitting, which stops the agents. `tray.rs`: that icon, and what each line of its menu does. `menu.rs`: the menu, which on Windows is a small window of Lacrax, and elsewhere that of the system. `hidden_icons.rs`: how that window stays open among the icons that Windows hides. `notices.rs`: the notices of Windows, with `notices_linux.rs` and `notices_macos.rs` in its place there. `update.rs`: finds a new version of Lacrax, brings it and installs it. `diagnosis.rs`: what is copied for an issue.
  - `common/`: what every folder uses. `problem.rs`: everything that can go wrong, by its name. `log.rs`: what failed with nobody waiting for the answer, in `~/.lacrax/logs`. `files.rs`: writing a file whole, for whoever may be reading it. `unix.rs`: how Linux and macOS open a program.
- `src-tauri/tests/`: end-to-end runs of the engine with real processes. `tests/app/`: the built program, used through its window. CI does it with the installer it has just made, installed.
- `scripts/`: the check, the commands of Rust that `package.json` runs, what a pull request must keep, the version, what a release says, when it goes out and what the installed ones read to update, the Linux of Docker (`linux/`), the icons and screenshots, and the start time and memory the README promises. `assets/`: the logo and the images of the README.
- `locales/`: the texts in each language, written by Verbaly. `verbaly.lock` goes with them.
- `changelog/CHANGELOG.md`: one entry per version, newest first.

## Rules every change keeps

- **Permissions fail closed.** No answer, an error or data that cannot be read ends in a denial. No agent is ever launched with permissions turned off.
- **Lacrax uses the official `claude` and `codex` installed on the machine.** It never reads, stores or copies their credentials, nor the internal files of `~/.claude` and `~/.codex`: what it needs, it asks each program.
- **What the person writes to an agent at work waits on disk** and is read once: whoever renames it first, the agent or the person who takes it back, has it. Nothing is lost if its turn ends before: it goes next.
- **Status is rebuilt from disk** (`Engine::tick`). Nothing that closing the app would lose lives only in memory.
- **Only quitting stops the agents,** and with one at work it asks first (`closing.rs`). They outlive a closed window, an update and a Lacrax that fails.
- **Each task works in its own worktree**, on its own `lacrax/<name>` branch. A chat has no project: it works in an empty folder of its own, `~/.lacrax/chats/<id>`, and never in one of the person. The person's checkout is touched only by `git/merge.rs`, when they press Merge: never over changes of theirs or a file git ignores, and with no commit. No other branch moves. It leaves the machine only through `git/push.rs`, when they press Create PR or Upload: that branch, to the repository they were shown, never by force. Closing the task saves there what was pending and deletes the copy, with what git ignores in it: **if it could not be saved, nothing is deleted**. Deleting a conversation takes away what Lacrax keeps of it, and never a branch.
- **A change to a table is a new step at the end of `MIGRATIONS`** (`db/history.rs`), with its test. A published step is never edited: someone already ran it.
- **One path per job.** All git goes through `git/`, every AI through `ai/` and its own folder, every call to GitHub through `github.rs`, every call from the window through `api.ts`. Extend the path; never add a second one.
- **A component dresses only what it writes itself.** The primitives take a `variant`, and the gap with a neighbor is set by whoever holds both. ESLint keeps who can use whom, and `scripts/check-styles.mjs` finds a style nobody wears.
- **An agent of the person is a plugin of Claude Code** (`~/.lacrax/agents`), and works with it or with Codex, which takes its instructions, its skills and its servers. Its hooks and its helpers run only with Claude Code, and the window says so. What builds one has no tools: it is given in words what the person attached, it proposes, and the files change when the person says yes. How it does its tasks is chosen apart from who builds it. `plugin::check` refuses whatever would act without asking. What acts by itself, its hooks and servers, takes tasks only as it was approved. Each task keeps the agent as it was when it was asked.
- **What the person attaches is only read.** A file goes as a copy, and a folder stays where it is: its agent reads it without asking, and asks to change it, also when edits are accepted (`rule`, in `claude/cli.rs`, and `Reach`, in `codex/reads.rs`).
- **While something loads, the window shows its shape** (`Skeleton`) and never says that there is none.
- **What an agent sends is untrusted**: texts, paths and commands are shown, never rendered as HTML nor run. The one piece that writes HTML is `components/talk/CodeText.tsx`, the colors of code, and highlight.js escapes what goes in.
- **What crosses between the window and Rust has its type in Rust**, listed in `contract.rs`. After changing one, `pnpm types`; a kind the window has no words for does not compile.
- **Every behavior change has a test, and a test that guards a fix was seen failing** without it before it is trusted.

## Writing

- **Everything in English**: code, comments, documents and the texts of the interface, which are written where they are used, inside `` t`...` ``. Plain words: "task" and not "run", "copy" and not "worktree".
- **Every text has its Spanish** in `locales/es.json`, through [Verbaly](https://verbaly.dev): `pnpm texts` extracts what is new, and `pnpm check` fails while a translation is missing. Name the function `t` and nothing else `t` next to it.
- **The backend never writes a sentence for the person.** It sends a `Reason` (`common/problem.rs`) or a kind, and the window gives it its words (`src/utils/problems.ts`, `src/utils/tasks.ts`).
- **A comment is one line of at most 100 characters**, and only for a constraint the code cannot show. The longer why goes to the changelog.
- **No em dash and no en dash** anywhere: use a comma, a colon, parentheses or a new sentence.
- **An error says what happened and what to do.** A button says what it does.
- **Counts live in one place**: the changelog entry of their version.
- The orange of the brand means "your turn" and is used for nothing else: its piece, and the button that settles it. Allowing is never in orange.

## Commits and pull requests

- **The maintainer works on `develop`**, one subject per commit, and `pnpm check` passes before each one. Everyone else opens a pull request to it.
- **The title is short and says one thing**, with its kind first: `[Feat]: Close to the tray`, `[Fix]: Agents lose permissions after an update`. The kinds are `[Feat]`, `[Fix]`, `[Doc]`, `[Test]` and `[Chore]`. A merged pull request leaves its title as the commit.
- **Only the commit `release: Implement vX.Y.Z` publishes.** It is written like no other on purpose. It brings the version and its entry in the changelog, and once CI is green it becomes a tag and a GitHub Release with the installer (`scripts/release-plan.mjs`). No other commit changes either of them, and CI refuses both in a pull request (`scripts/check-pr.mjs`).
- **A person answers for every commit** and merges every pull request: no co-author trailers and no "generated with" lines.
- TypeScript runs side by side on purpose: `tsc` is TypeScript 7 native, and the `typescript` package is the TypeScript 6 API that eslint needs.
- [REVIEW.md](REVIEW.md) says what a review looks for.
