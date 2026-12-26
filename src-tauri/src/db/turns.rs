//! The turns of a task: what the person asked for each time, and the process that answers it.

use super::{Db, Turn, db_error};
use crate::common::Res;
use rusqlite::{Row, params};
use serde_json::json;

fn read_turn(r: &Row) -> rusqlite::Result<Turn> {
    Ok(Turn {
        id: r.get(0)?,
        instruction: r.get(1)?,
        images: r.get(2)?,
        attached: serde_json::from_str(&r.get::<_, String>(3)?).unwrap_or_default(),
        pid: r.get(4)?,
        started_at: r.get::<_, i64>(5)? as u64,
        closed: r.get(6)?,
    })
}

impl Db {
    pub fn turns(&self, task: &str) -> Res<Vec<Turn>> {
        let mut q = self
            .0
            .prepare("select id, instruction, images, attached, pid, started_at, closed from turns where task = ?1 order by n")
            .map_err(db_error)?;
        q.query_map([task], read_turn)
            .map_err(db_error)?
            .collect::<Result<_, _>>()
            .map_err(db_error)
    }

    pub fn create_turn(&self, task: &str, t: &Turn) -> Res<()> {
        self.0
            .execute(
                "insert into turns (id, task, instruction, images, attached) values (?1, ?2, ?3, ?4, ?5)",
                params![t.id, task, t.instruction, t.images, json!(t.attached).to_string()],
            )
            .map_err(db_error)
            .map(drop)
    }

    /// Or nothing at all. With no other turn, it goes in `session`: there is nothing to go back to.
    pub fn replace_turn(&self, task: &str, before: &str, t: &Turn, session: &str) -> Res<()> {
        let all = self.0.unchecked_transaction().map_err(db_error)?;
        all.execute("delete from turns where id = ?1", [before]).map_err(db_error)?;
        self.create_turn(task, t)?;
        all.execute(
            "update tasks set session_started = 0, session = ?2
             where id = ?1 and 1 = (select count(*) from turns where task = ?1)",
            [task, session],
        )
        .map_err(db_error)?;
        all.commit().map_err(db_error)
    }

    pub fn set_process(&self, turn: &str, pid: u32, started_at: u64) -> Res<()> {
        self.0
            .execute(
                "update turns set pid = ?2, started_at = ?3 where id = ?1",
                params![turn, pid, started_at as i64],
            )
            .map_err(db_error)
            .map(drop)
    }

    pub fn close_turn(&self, turn: &str, tokens: u64) -> Res<()> {
        self.0
            .execute(
                "update turns set closed = 1, tokens = ?2 where id = ?1",
                params![turn, tokens as i64],
            )
            .map_err(db_error)
            .map(drop)
    }
}
