//! What becomes of the copy of a task when it is closed, and when somebody picks it up again.

use super::Engine;
use crate::{
    common::{Reason, Res, lock},
    db::{Status, Task},
    git::{self, Fit, MergeCheck, Work},
};
use serde::Serialize;
use std::{
    fs,
    path::{Path, PathBuf},
    sync::MutexGuard,
};
use uuid::Uuid;

/// A folder without its `.git` is no copy: an editor makes it again when it saves an old file.
fn has_copy(t: &Task) -> bool {
    Path::new(&t.folder).join(".git").exists()
}

/// What goes away with the branch and the copy of a task.
#[derive(Serialize, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Loss {
    pub files: u32,
    pub added: u32,
    /// The branch of the person that has all of it right now, if there is one.
    pub kept_in: String,
}

impl Engine {
    /// Taken before `step`, never after: closing, going on and deleting a copy never meet.
    pub(super) fn lock_copies(&self) -> MutexGuard<'_, ()> {
        lock(&self.copies)
    }

    pub(super) fn repo_of(&self, t: &Task) -> Res<PathBuf> {
        Ok(self.db().repo(&t.project)?.into())
    }

    /// Closes a task that needs nothing else, done or cancelled, with its work in its branch.
    pub fn close(&self, id: &str, done: bool) -> Res<()> {
        let _copies = self.lock_copies();
        let t = self.db().task(id)?;
        if t.status.is_open() {
            return Err(Reason::TaskOpen.into());
        }
        let copy = Path::new(&t.folder);
        // With its project moved elsewhere there is nowhere to save: it closes, and the copy stays.
        if !t.discarded && git::is_worktree(copy) {
            git::save(&self.repo_of(&t)?, copy, &t.branch, &t.title).map_err(|e| {
                match e.reason {
                    Reason::BranchInUse => e,
                    _ => Reason::WorkNotSaved.with(e.detail),
                }
            })?;
        }
        let _step = self.lock_step();
        let status = if done { Status::Done } else { Status::Cancelled };
        self.db().set_status(id, status, None)?;
        self.tasks_changed();
        self.settled(id);
        Ok(())
    }

    /// How the work of a closed task fits in the folder of the person, as both are now.
    pub fn check_merge(&self, id: &str) -> Res<MergeCheck> {
        let _copies = self.lock_copies();
        let t = self.mergeable(id)?;
        let mut check = git::check_merge(&self.repo_of(&t)?, &t.branch)?;
        // The person may have merged it on their own, or gone back.
        let merged = match check.fit {
            Fit::Merged | Fit::Placed => check.into.as_str(),
            Fit::Ready if t.merged_into == check.into => "",
            _ => &t.merged_into,
        };
        self.note_merged(&t, merged)?;
        // It is there, and the person has corrected it since: nothing for the agent to solve.
        if t.merged_into == check.into && check.fit != Fit::Ready && check.fit != Fit::Placed {
            check.fit = Fit::Merged;
        }
        Ok(check)
    }

    /// What would be lost by discarding a task, as it is now and not as its agent left it.
    pub fn loss(&self, id: &str) -> Res<Loss> {
        let changes = self.work(id, |work, base| work.changes(base))?;
        let _copies = self.lock_copies();
        let t = self.db().task(id)?;
        let copy = Path::new(&t.folder);
        let mut kept_in = String::new();
        if t.status.is_closed() {
            let repo = self.repo_of(&t)?;
            // What the person did in it after closing goes to the branch, as when it is released.
            if git::is_worktree(copy) {
                git::save(&repo, copy, &t.branch, &t.title)?;
            }
            let check = git::check_merge(&repo, &t.branch)?;
            if matches!(check.fit, Fit::Merged | Fit::Placed) {
                kept_in = check.into;
            }
        }
        let added = changes.iter().map(|c| c.added).sum();
        Ok(Loss { files: changes.len() as u32, added, kept_in })
    }

    /// The only thing that touches the folder of the person, and only when they ask for it.
    pub fn merge(&self, id: &str, into: &str) -> Res<()> {
        let _copies = self.lock_copies();
        let t = self.mergeable(id)?;
        git::merge(&self.repo_of(&t)?, &t.branch, into)?;
        self.note_merged(&t, into)
    }

    /// Until it is closed, part of the work may be only in its copy.
    pub(super) fn mergeable(&self, id: &str) -> Res<Task> {
        let t = self.db().task(id)?;
        match t {
            t if t.discarded => Err(Reason::WorkDiscarded.into()),
            t if !t.status.is_closed() => Err(Reason::TaskOpen.into()),
            t => Ok(t),
        }
    }

    fn note_merged(&self, t: &Task, into: &str) -> Res<()> {
        if t.merged_into != into {
            self.db().set_merged(&t.id, into)?;
            self.tasks_changed();
        }
        Ok(())
    }

    /// The only thing that loses work: the branch goes now, and the copy as soon as it can.
    pub fn discard(&self, id: &str) -> Res<()> {
        let _copies = self.lock_copies();
        let _step = self.lock_step();
        let t = self.db().task(id)?;
        if t.status.is_open() {
            return Err(Reason::TaskOpen.into());
        }
        let repo = self.repo_of(&t)?;
        if let Some(folder) = git::open_elsewhere(&repo, &t.branch, Path::new(&t.folder))? {
            return Err(Reason::BranchInUse.with(folder));
        }
        // First of all: if Lacrax closes right here, nobody takes the task for one with its work.
        self.db().discard(id)?;
        self.tasks_changed();
        self.settled(id);
        git::delete_branch(&repo, &t.branch)
    }

    /// A closed task needs no copy. One that something has open waits for the next time.
    pub fn release_copies(&self) {
        self.guard("releasing copies", || {
            let mut tasks = self.db().tasks()?;
            tasks.retain(has_copy);
            let gone = self.gone().map_err(|e| Reason::HomeUnavailable.with(e))?;
            for t in tasks {
                if let Err(e) = self.release(&t.id, &gone) {
                    // Nothing for the person to solve: the work is safe and it is tried again.
                    self.log.write(&format!("copy of {}: {e}", t.id));
                }
            }
            self.empty(&gone);
            Ok(())
        });
    }

    /// Where what is not needed any more waits to be deleted.
    pub(super) fn gone(&self) -> std::io::Result<PathBuf> {
        let gone = self.home.join("gone");
        fs::create_dir_all(&gone).map(|()| gone)
    }

    /// With no lock taken: a large one takes a while.
    pub(super) fn empty(&self, gone: &Path) {
        for old in fs::read_dir(gone).into_iter().flatten().flatten() {
            let _ = fs::remove_dir_all(old.path());
        }
    }

    pub(super) fn release(&self, id: &str, gone: &Path) -> Result<(), String> {
        let _copies = self.lock_copies();
        // Read with the lock taken: somebody may have picked it up again.
        let t = self.db().task(id).map_err(|e| e.detail)?;
        let copy = Path::new(&t.folder);
        if !t.status.is_closed() || !git::is_worktree(copy) {
            return Ok(());
        }
        let repo = self.repo_of(&t).map_err(|e| e.detail)?;
        if t.discarded {
            git::delete_branch(&repo, &t.branch).map_err(|e| e.detail)?;
        } else {
            // Again, since the person may have touched it after closing the task.
            git::save(&repo, copy, &t.branch, &t.title).map_err(|e| e.detail)?;
            if git::holds_a_repo(copy).map_err(|e| e.detail)? {
                return Err("it has another repository inside, that git does not keep".into());
            }
        }
        git::take_out(&repo, copy, &gone.join(Uuid::new_v4().to_string()))
            .map_err(|e| e.to_string())?;
        // Its agent is written again for each turn: nothing of it is only there.
        let _ = fs::remove_dir_all(self.crew_folder(id));
        Ok(())
    }

    /// Gives a closed task its copy back, in the same place: Claude looks its session up by folder.
    pub(super) fn restore_copy(&self, t: &Task) -> Res<()> {
        if t.is_chat() {
            return fs::create_dir_all(&t.folder).map_err(|e| Reason::TaskNotPrepared.with(e));
        }
        if has_copy(t) {
            return Ok(());
        }
        git::restore_worktree(&self.repo_of(t)?, Path::new(&t.folder), &t.branch)
    }

    /// Reads the work of a task, wherever it is. The copy of a closed one does not go meanwhile.
    pub fn work<T>(&self, id: &str, read: impl FnOnce(&Work, &str) -> Res<T>) -> Res<T> {
        let t = self.db().task(id)?;
        if t.discarded {
            return Err(Reason::WorkDiscarded.into());
        }
        let _copies = t.status.is_closed().then(|| self.lock_copies());
        if has_copy(&t) {
            return read(&Work::Copy(Path::new(&t.folder)), &t.base);
        }
        let repo = self.repo_of(&t)?;
        if !git::branch_exists(&repo, &t.branch) {
            return Err(Reason::BranchMissing.with(&t.branch));
        }
        read(&Work::branch(&repo, &t.branch), &t.base)
    }
}

/// Out of its place at once, whatever it takes to delete it.
pub(super) fn throw(folder: &Path, gone: &Path) -> Res<()> {
    if !folder.exists() {
        return Ok(());
    }
    fs::rename(folder, gone.join(Uuid::new_v4().to_string()))
        .map_err(|e| Reason::TaskNotDeleted.with(e))
}
