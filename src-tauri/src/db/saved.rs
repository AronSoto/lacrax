//! The tasks that the person keeps to ask for them again.

use super::{Db, SavedTask, db_error};
use crate::{ai::Ai, common::Res};
use rusqlite::Row;

impl Db {
    pub fn saved_tasks(&self) -> Res<Vec<SavedTask>> {
        let ask = "select id, name, instruction, project, ai, agent from saved order by rowid";
        let mut q = self.0.prepare(ask).map_err(db_error)?;
        let read = |r: &Row| {
            Ok(SavedTask {
                id: r.get(0)?,
                name: r.get(1)?,
                instruction: r.get(2)?,
                project: r.get(3)?,
                ai: Ai::from_text(&r.get::<_, String>(4)?).unwrap_or_default(),
                agent: r.get(5)?,
            })
        };
        q.query_map([], read).map_err(db_error)?.collect::<Result<_, _>>().map_err(db_error)
    }

    pub fn save_task(&self, s: &SavedTask) -> Res<()> {
        self.change(
            "insert into saved (id, name, instruction, project, ai, agent) values (?1, ?2, ?3, ?4, ?5, ?6)",
            [&s.id, &s.name, &s.instruction, &s.project, s.ai.as_str(), &s.agent],
        )
    }

    pub fn forget_saved(&self, id: &str) -> Res<()> {
        self.change("delete from saved where id = ?1", [id])
    }
}
