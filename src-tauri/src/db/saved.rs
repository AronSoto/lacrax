//! The tasks that the person keeps to ask for them again.

use super::{Db, SavedTask, ai};
use crate::common::Res;

impl Db {
    pub fn saved_tasks(&self) -> Res<Vec<SavedTask>> {
        let ask = "select id, name, instruction, project, ai, agent from saved order by rowid";
        self.all(ask, [], |r| {
            Ok(SavedTask {
                id: r.get("id")?,
                name: r.get("name")?,
                instruction: r.get("instruction")?,
                project: r.get("project")?,
                ai: ai(r)?,
                agent: r.get("agent")?,
            })
        })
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
