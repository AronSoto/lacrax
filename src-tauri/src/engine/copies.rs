//! What becomes of the copy of a task when it is closed, and when somebody picks it up again.

use super::{Engine, Event};
use crate::{
    Res,
    db::{Status, Task},
    git::{self, Work},
    problem::Reason,
};
use serde_json::Value;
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

impl Engine {
    /// Taken before `step`, never after: closing, going on and deleting a copy never meet.
    pub(super) fn lock_copies(&self) -> MutexGuard<'_, ()> {
        self.copies.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn repo_of(&self, t: &Task) -> Res<PathBuf> {
        let projects = self.db().projects()?;
        let project = projects.into_iter().find(|p| p.id == t.project);
        Ok(project.ok_or(Reason::ProjectMissing)?.path.into())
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
        if git::is_worktree(copy) {
            git::save(&self.repo_of(&t)?, copy, &t.branch, &t.title).map_err(|e| {
                match e.reason {
                    Reason::BranchInUse => e,
                    _ => Reason::WorkNotSaved.with(e.detail),
                }
            })?;
        }
        let _step = self.lock_step();
        let status = if done { Status::Done } else { Status::Cancelled };
        self.db().set_status(id, status, &Value::Null)?;
        (self.notify)(Event::Tasks);
        (self.notify)(Event::Settled(id.into()));
        Ok(())
    }

    /// A closed task needs no copy. One that something has open waits for the next time.
    pub fn release_copies(&self) {
        self.guard("releasing copies", || {
            let mut tasks = self.db().tasks()?;
            tasks.retain(has_copy);
            let gone = self.home.join("gone");
            fs::create_dir_all(&gone).map_err(|e| Reason::HomeUnavailable.with(e))?;
            for t in tasks {
                if let Err(e) = self.release(&t.id, &gone) {
                    // Nothing for the person to solve: the work is safe and it is tried again.
                    self.log.write(&format!("copy of {}: {e}", t.id));
                }
            }
            // With no lock taken: a large one takes a while.
            for old in fs::read_dir(&gone).into_iter().flatten().flatten() {
                let _ = fs::remove_dir_all(old.path());
            }
            Ok(())
        });
    }

    fn release(&self, id: &str, gone: &Path) -> Result<(), String> {
        let _copies = self.lock_copies();
        // Read with the lock taken: somebody may have picked it up again.
        let t = self.db().task(id).map_err(|e| e.detail)?;
        let copy = Path::new(&t.folder);
        if !t.status.is_closed() || !git::is_worktree(copy) {
            return Ok(());
        }
        let repo = self.repo_of(&t).map_err(|e| e.detail)?;
        // Again, since the person may have touched it after closing the task.
        git::save(&repo, copy, &t.branch, &t.title).map_err(|e| e.detail)?;
        if git::holds_a_repo(copy).map_err(|e| e.detail)? {
            return Err("it has another repository inside, that git does not keep".into());
        }
        git::take_out(&repo, copy, &gone.join(Uuid::new_v4().to_string()))
            .map_err(|e| e.to_string())
    }

    /// Gives a closed task its copy back, in the same place: Claude looks its session up by folder.
    pub(super) fn restore_copy(&self, t: &Task) -> Res<()> {
        if has_copy(t) {
            return Ok(());
        }
        git::restore_worktree(&self.repo_of(t)?, Path::new(&t.folder), &t.branch)
    }

    /// Reads the work of a task, wherever it is. The copy of a closed one does not go meanwhile.
    pub fn work<T>(&self, id: &str, read: impl FnOnce(&Work, &str) -> Res<T>) -> Res<T> {
        let t = self.db().task(id)?;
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
