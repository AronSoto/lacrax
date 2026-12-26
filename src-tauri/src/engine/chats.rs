//! Conversations with no project, what each one is called and how one goes away for good.

use super::{Engine, Event};
use crate::{
    ai::{self, CHAT, RULES},
    common::{Reason, Res},
    db::Task,
};
use std::{
    fs,
    path::{Path, PathBuf},
};
use uuid::Uuid;

const LONGEST: usize = 90;
/// To name a conversation, how it begins is enough.
const ENOUGH: usize = 2000;

/// What whoever does it is told, before anything else.
pub(super) fn rules_of(t: &Task) -> &'static str {
    if t.is_chat() { CHAT } else { RULES }
}

pub(super) fn clean(title: &str) -> String {
    let words = title.split_whitespace().collect::<Vec<_>>().join(" ");
    ai::truncate_text(words.trim_matches(['"', '“', '”', '«', '»', '`']), LONGEST)
}

impl Engine {
    /// Empty and out of any repository: a chat sees nothing of the person until they show it.
    pub(super) fn chat_folder(&self, id: &str) -> PathBuf {
        self.home.join("chats").join(id)
    }

    /// Its AI names it, once there is a subject. Until then it stays as it was, without a name.
    pub fn name(&self, id: &str) {
        self.guard("naming a conversation", || {
            let (t, turns) = {
                let db = self.db();
                (db.task(id)?, db.turns(id)?)
            };
            if t.is_named {
                return Ok(());
            }
            let said: Vec<_> = turns.iter().map(|turn| turn.instruction.as_str()).collect();
            let said = ai::truncate_text(&said.join("\n\n"), ENOUGH);
            let asked = self.program(t.ai).and_then(|p| t.ai.title(&p, &self.home, &said));
            // If it cannot, nobody has to do anything: what was asked for is a name too.
            let title = match asked {
                Ok(None) => return Ok(()),
                Ok(Some(title)) => clean(&title),
                Err(_) => String::new(),
            };
            let title = if title.is_empty() { &t.title } else { &title };
            if self.db().name_task(id, title)? {
                (self.notify)(Event::Tasks);
            }
            Ok(())
        });
    }

    pub fn rename(&self, id: &str, title: &str) -> Res<()> {
        let title = clean(title);
        if !title.is_empty() {
            self.db().rename_task(id, &title)?;
            (self.notify)(Event::Tasks);
        }
        Ok(())
    }

    /// All that Lacrax keeps of a conversation. A branch with work in it is of the person.
    pub fn delete(&self, id: &str) -> Res<()> {
        let failed = |e: String| Reason::TaskNotDeleted.with(e);
        let gone = self.gone().map_err(|e| failed(e.to_string()))?;
        let is_ready = |t: &Task| t.status.is_closed() || (t.is_chat() && !t.status.is_open());
        // Of a task that is not closed, part of the work may be only in its copy.
        if !is_ready(&self.db().task(id)?) {
            return Err(Reason::TaskOpen.into());
        }
        self.release(id, &gone).map_err(failed)?;
        {
            let _copies = self.lock_copies();
            let _step = self.lock_step();
            // Read with the locks taken: somebody may have picked it up again.
            let t = self.db().task(id)?;
            if !is_ready(&t) {
                return Err(Reason::TaskOpen.into());
            }
            let turns = self.db().turns(id)?;
            // First what is on disk: if Lacrax closes right here, it can be deleted again.
            if t.is_chat() {
                throw(Path::new(&t.folder), &gone).map_err(|e| failed(e.to_string()))?;
            }
            for turn in &turns {
                throw(self.run(&turn.id).folder(), &gone).map_err(|e| failed(e.to_string()))?;
            }
            let _ = fs::remove_dir_all(self.crew_folder(id));
            self.db().delete_task(id)?;
            self.readers().tasks.remove(id);
        }
        (self.notify)(Event::Tasks);
        (self.notify)(Event::Settled(id.into()));
        self.empty(&gone);
        Ok(())
    }
}

/// Out of its place at once, whatever it takes to delete it.
pub(super) fn throw(folder: &Path, gone: &Path) -> std::io::Result<()> {
    if !folder.exists() {
        return Ok(());
    }
    fs::rename(folder, gone.join(Uuid::new_v4().to_string()))
}
