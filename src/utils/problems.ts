import type { Reason as BackendReason } from '@lacrax/lib/backend';
import type { T } from '@lacrax/lib/i18n';

// What the backend says went wrong, and what fails before reaching it.
export type Reason = BackendReason | 'image_too_big' | 'unknown';
export interface Problem {
  reason: Reason;
  detail: string;
}

const texts = (t: T, detail: string): Record<Reason, string> => ({
  unexpected: t`Something failed inside Lacrax, which goes on working: ${detail}`,
  home_unavailable: t`Lacrax could not create its folder. ${detail}`,
  history_error: t`There was a problem with the history: ${detail}`,
  history_unreadable: t`Your history could not be opened, ${detail}. Close any other program that is using it and open Lacrax again.`,
  history_damaged: t`Your history is damaged and cannot be read: ${detail}. To start with an empty one, move the files that start with lacrax.db somewhere else and open Lacrax again. The work of your agents is not deleted: that of closed tasks is in their branches, and the rest in the worktrees folder, next to it.`,
  history_newer: t`Your history belongs to a newer version of Lacrax, and this one cannot read it. Nothing was changed. Install the latest version.`,
  history_backup: t`A copy of your history could not be saved before updating it: ${detail}. Nothing was changed. Check that there is space left on the disk and open Lacrax again.`,
  history_migration: t`Your history could not be updated to this version: ${detail}. It was left as it was. To keep working, install the previous version again.`,
  project_missing: t`Choose a project.`,
  project_not_saved: t`The project could not be saved.`,
  task_missing: t`That task no longer exists.`,
  task_empty: t`The task has no messages.`,
  task_busy: t`The agent is still working. Wait for it to finish, or stop it to write to it.`,
  task_open: t`Stop the task before closing it.`,
  task_not_prepared: t`The task could not be prepared: ${detail}`,
  prompt_empty: t`Write what you need first.`,
  prompt_not_saved: t`Your message could not be saved: ${detail}`,
  image_type: t`Only PNG, JPG, GIF or WebP images can be attached.`,
  image_damaged: t`One of the images is damaged.`,
  image_too_big: t`Each image can weigh up to 10 MB.`,
  permission_mode: t`That permission mode is not available in Lacrax.`,
  request_gone: t`That request is no longer waiting.`,
  file_not_saved: t`A file could not be saved: ${detail}`,
  file_unreadable: t`The file could not be read. ${detail}`,
  file_outside: t`That file is outside the project.`,
  file_too_big: t`The file weighs more than 1 MB. Open it in your editor.`,
  file_binary: t`It is a binary file: it cannot be shown as text.`,
  git_missing: t`Git could not be used: ${detail}`,
  git_failed: detail,
  not_a_repo: t`That folder is not a git repository. Choose the folder of one.`,
  repo_without_commits: t`That repository has no commits yet. Make the first one and add it again.`,
  worktree_failed: t`The working copy could not be created: ${detail}`,
  work_not_saved: t`The task is still open, because its work could not be saved in its branch: ${detail}`,
  branch_missing: t`The branch ${detail} is no longer in the project. If you merged it, its changes are there.`,
  branch_in_use: t`The branch of this task is open in ${detail}. Switch to another one there, and try again.`,
  git_too_old: t`Merging from Lacrax needs Git 2.38 or newer. Update it and try again.`,
  no_branch_open: t`Your folder has no branch open. Switch to one and try again.`,
  other_branch_open: t`Your folder has ${detail} open now, so nothing was merged. Look at it again.`,
  merge_clash: t`Nothing was merged: it clashes with what changed in your folder, in ${detail}.`,
  folder_changed: t`Nothing was merged: your folder has changes with no commit, in ${detail}.`,
  files_in_the_way: t`Nothing was merged: it would write over ${detail}, which git does not watch.`,
  merge_failed: t`Nothing was merged, because git could not write in your folder: ${detail}`,
  work_discarded: t`You discarded the work of this task.`,
  github_missing: t`GitHub CLI is not on this PC. Install it from Settings, Connections.`,
  github_signed_out: t`GitHub CLI has no session. Sign in from Settings, Connections.`,
  github_silent: t`GitHub did not answer. Check your connection and try again. ${detail}`,
  github_failed: t`GitHub answered with a problem: ${detail}`,
  not_on_github: t`This project is not on GitHub.`,
  repo_hidden: t`Your GitHub account cannot see ${detail}. Check that it is the right account.`,
  repo_read_only: t`Your GitHub account cannot upload to ${detail}. Ask its owner for permission.`,
  keys_in_branch: t`Nothing was uploaded: the commits of this task have ${detail}, which git ignores in your project because it can hold passwords. Ask the agent to take it out of its commits.`,
  pull_changed: t`Nothing was uploaded: something changed on GitHub since you opened this. Read it again before you publish.`,
  branch_taken: t`Nothing was uploaded: on GitHub, the branch ${detail} has commits that are not here. Ask the agent to bring them to its branch, and try again.`,
  push_failed: t`The branch could not be uploaded: ${detail}`,
  pull_failed: t`The branch is on GitHub, but the PR could not be created: ${detail}`,
  claude_missing: t`Claude Code is not on this PC. Install it, or say where it is in Settings.`,
  claude_moved: t`Claude Code is not in the chosen location. Change it in Settings.`,
  claude_not_opened: t`Claude Code could not be opened: ${detail}`,
  claude_silent: t`Claude Code did not answer.`,
  claude_error: detail || t`Claude Code ended with an error.`,
  codex_missing: t`Codex is not on this PC. Install it, or say where it is in Settings.`,
  codex_moved: t`Codex is not in the chosen location. Change it in Settings.`,
  codex_not_opened: t`Codex could not be opened: ${detail}`,
  codex_silent: t`Codex did not answer.`,
  codex_error: detail || t`Codex ended with an error.`,
  codex_unguarded: t`Nothing was started: Codex would not ask you before everything it does (${detail}). Update Lacrax or, if your company manages your Codex, ask for its rules.`,
  process_closed: t`The process closed halfway through the work. What it did is saved.`,
  stopped_by_person: t`You stopped it. What it did is saved.`,
  editor_missing: t`${detail} is not on this PC.`,
  link_invalid: t`That link is not a web page.`,
  link_failed: t`The link could not be opened: ${detail}`,
  notice_failed: t`Windows did not show the notification: ${detail}`,
  update_unknown: t`Lacrax could not ask for new versions: ${detail}`,
  update_gone: t`That version is no longer available. Open Lacrax again.`,
  update_offline: t`It could not be downloaded. Check your connection and try again.`,
  update_unsigned: t`The download does not carry the signature of Lacrax, so nothing was installed.`,
  update_failed: t`It could not be installed: ${detail}`,
  unknown: detail,
});

export const explain = (t: T, p: Problem) => texts(t, p.detail)[p.reason].trim();

// Whatever a call rejects with: almost always a Problem, and a plain text when Tauri itself fails.
export const toProblem = (e: unknown): Problem =>
  typeof e === 'object' && e !== null && 'reason' in e
    ? { reason: (e as Problem).reason, detail: (e as Problem).detail ?? '' }
    : { reason: 'unknown', detail: String(e) };
