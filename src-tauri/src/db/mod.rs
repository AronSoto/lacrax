//! The history in SQLite: a file for each table, and what all of them use.

use crate::common::{Problem, Reason, Res};
use rusqlite::{Connection, Params, params};

mod agents;
mod history;
mod key;
mod projects;
mod records;
mod saved;
mod tasks;
mod turns;

pub use key::Key;
pub use records::*;

pub struct Db(Connection);

fn db_error(x: rusqlite::Error) -> Problem {
    Reason::HistoryError.with(x)
}

impl Db {
    fn change(&self, sql: &str, values: impl Params) -> Res<()> {
        self.0.execute(sql, values).map_err(db_error).map(drop)
    }

    pub fn pin(&self, what: Pinnable, id: &str, is_pinned: bool) -> Res<()> {
        let table = match what {
            Pinnable::Agent => "agents",
            Pinnable::Project => "projects",
            Pinnable::Task => "tasks",
        };
        self.0
            .execute(
                &format!("update {table} set is_pinned = ?2 where id = ?1"),
                params![id, is_pinned],
            )
            .map_err(db_error)
            .map(drop)
    }
}
