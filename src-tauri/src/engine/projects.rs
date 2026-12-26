//! The projects of the person: they come in, get another name and go, and their folder never moves.

use super::{Engine, Event, chats::clean};
use crate::{
    common::{Reason, Res, lock},
    db::{Pinnable, Project},
    git,
};
use std::path::Path;
use uuid::Uuid;

impl Engine {
    /// One that was here before comes back with its name and its tasks.
    pub fn add_project(&self, folder: &Path) -> Res<Project> {
        let path = git::root(folder)?;
        let name = Path::new(&path)
            .file_name()
            .map_or_else(|| path.clone(), |n| n.to_string_lossy().into_owned());
        let id = Uuid::new_v4().to_string();
        let db = self.db();
        db.add_project(&Project { id, name, path: path.clone(), is_pinned: false })?;
        db.projects()?.into_iter().find(|p| p.path == path).ok_or(Reason::ProjectNotSaved.into())
    }

    /// Out of Lacrax, and only that: its folder, its branches and what was said stay.
    pub fn remove_project(&self, id: &str) -> Res<()> {
        // With all of them taken no task of it begins, goes on or closes meanwhile.
        let _creating = lock(&self.creating);
        let _copies = self.lock_copies();
        let _step = self.lock_step();
        {
            let db = self.db();
            db.project(id)?;
            if db.unfinished(id)? > 0 {
                return Err(Reason::ProjectInUse.into());
            }
            db.remove_project(id)?;
        }
        (self.notify)(Event::Tasks);
        Ok(())
    }

    /// Only here: its folder is called as it was.
    pub fn rename_project(&self, id: &str, name: &str) -> Res<()> {
        let name = clean(name);
        if !name.is_empty() {
            let db = self.db();
            db.project(id)?;
            db.rename_project(id, &name)?;
            drop(db);
            (self.notify)(Event::Tasks);
        }
        Ok(())
    }

    pub fn pin(&self, what: Pinnable, id: &str, is_pinned: bool) -> Res<()> {
        self.db().pin(what, id, is_pinned)?;
        (self.notify)(Event::Tasks);
        Ok(())
    }
}
