//! The turns of a task: what the person asked for each time, and the process that answers it.

use super::{Db, Turn, from_json};
use crate::common::Res;
use rusqlite::{Row, params};
use serde_json::json;

const TURNS: &str =
    "select id, instruction, images, attached, pid, started_at, closed from turns where task = ?1";

const LAST: &str = "order by n desc limit 1";

fn read_turn(r: &Row) -> rusqlite::Result<Turn> {
    Ok(Turn {
        id: r.get("id")?,
        instruction: r.get("instruction")?,
        images: r.get("images")?,
        attached: from_json(r, "attached")?,
        pid: r.get("pid")?,
        started_at: r.get::<_, i64>("started_at")? as u64,
        closed: r.get("closed")?,
    })
}

impl Db {
    pub fn turns(&self, task: &str) -> Res<Vec<Turn>> {
        self.all(&format!("{TURNS} order by n"), [task], read_turn)
    }

    /// Only that one: the watcher asks for it on each round, however long the conversation is.
    pub fn last_turn(&self, task: &str) -> Res<Option<Turn>> {
        self.one(&format!("{TURNS} {LAST}"), [task], read_turn)
    }

    pub fn create_turn(&self, task: &str, t: &Turn) -> Res<()> {
        self.change(
            "insert into turns (id, task, instruction, images, attached) values (?1, ?2, ?3, ?4, ?5)",
            params![t.id, task, t.instruction, t.images, json!(t.attached).to_string()],
        )
    }

    /// Or nothing at all. With no other turn, it goes in `session`: there is nothing to go back to.
    pub fn replace_turn(&self, task: &str, before: &str, t: &Turn, session: &str) -> Res<()> {
        self.together(|| {
            self.change("delete from turns where id = ?1", [before])?;
            self.create_turn(task, t)?;
            self.change(
                "update tasks set session_started = 0, session = ?2
                 where id = ?1 and 1 = (select count(*) from turns where task = ?1)",
                [task, session],
            )
        })
    }

    pub fn set_process(&self, turn: &str, pid: u32, started_at: u64) -> Res<()> {
        self.change(
            "update turns set pid = ?2, started_at = ?3 where id = ?1",
            params![turn, pid, started_at as i64],
        )
    }

    pub fn close_turn(&self, turn: &str, tokens: u64) -> Res<()> {
        self.change(
            "update turns set closed = 1, tokens = ?2 where id = ?1",
            params![turn, tokens as i64],
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Task;
    use std::path::Path;

    #[test]
    fn the_last_turn_is_found_without_going_through_the_others() {
        let db = Db::open(Path::new(":memory:")).unwrap();
        for task in ["t", "other"] {
            db.create_task(&Task { id: task.into(), ..Default::default() }).unwrap();
        }
        assert!(db.last_turn("t").unwrap().is_none());
        for (task, id) in [("t", "a"), ("t", "b"), ("other", "c")] {
            db.create_turn(task, &Turn { id: id.into(), ..Default::default() }).unwrap();
        }
        assert_eq!(db.last_turn("t").unwrap().unwrap().id, "b");
        let ask = format!("explain query plan {TURNS} {LAST}");
        let plan = db.all(&ask, ["t"], |r| r.get::<_, String>("detail")).unwrap();
        assert_eq!(plan, ["SEARCH turns USING INDEX turns_of_a_task (task=?)"]);
    }
}
