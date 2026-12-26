//! Opens the history, and takes one of an older version to that of today.

use super::Db;
use crate::common::{Problem, Reason, Res};
use rusqlite::{Connection, ErrorCode};
use std::{fs, path::Path};

/// Step n takes the history to version n (`user_version`). A published step is never edited.
const MIGRATIONS: &[&str] = &[
    // "if not exists": the test builds before 0.1.0 made these tables without a version.
    "create table if not exists projects (id text primary key, name text not null, path text not null unique);
     create table if not exists tasks (
       id text primary key, project text not null references projects (id), title text not null,
       status text not null, decision text not null default 'null', branch text not null, folder text not null,
       base text not null, session text not null, session_started integer not null default 0, model text not null,
       actual_model text not null default '', effort text not null, permissions text not null,
       added integer not null default 0, removed integer not null default 0, created_at integer not null, since integer not null);
     create table if not exists turns (
       n integer primary key autoincrement, id text not null unique, task text not null references tasks (id),
       instruction text not null, images integer not null default 0, pid integer not null default 0,
       started_at integer not null default 0, closed integer not null default 0, tokens integer not null default 0);
     create table if not exists allowed (project text not null references projects (id), command text not null,
       primary key (project, command));
     create table if not exists data (name text primary key, value text not null);",
    // Without it, reading the tasks goes through every turn of the history for each one.
    "create index turns_of_a_task on turns (task);",
    "alter table tasks add column started_from text not null default '';
     alter table tasks add column merged_into text not null default '';
     alter table tasks add column discarded integer not null default 0;
     alter table tasks add column files integer not null default 0;",
    "alter table tasks add column pull_request text not null default '';
     alter table tasks add column uploaded text not null default '';",
    "alter table tasks add column ai text not null default 'claude';
     alter table tasks add column starts_at integer not null default 0;",
    "create table agents (
       id text primary key, name text not null, job text not null, about text not null, face text not null,
       model text not null, effort text not null, permissions text not null,
       is_draft integer not null default 1, is_gone integer not null default 0,
       approved text not null default '', hooks_off text not null default '[]',
       proposal text not null default 'null', problem text not null default 'null', created_at integer not null);
     create table agent_turns (
       n integer primary key autoincrement, id text not null unique, agent text not null references agents (id),
       ai text not null, instruction text not null, answer text not null default '',
       pid integer not null default 0, started_at integer not null default 0, closed integer not null default 0);
     create index turns_of_an_agent on agent_turns (agent);
     create table saved (
       id text primary key, name text not null, instruction text not null,
       project text not null references projects (id), ai text not null, agent text not null default '');
     alter table tasks add column agent text not null default '';
     alter table tasks add column plugin text not null default '';",
    "alter table agents add column ai text not null default 'claude';",
    // The place of what has no project: every task goes on having one, and nobody sees this one.
    "insert into projects values ('', '', '');
     alter table tasks add column is_named integer not null default 1;",
    "alter table agents add column is_named integer not null default 0;
     alter table turns add column attached text not null default '[]';",
    // What was finished before stays waiting, as it was: nobody knows whether it was looked at.
    "alter table tasks add column is_seen integer not null default 1;
     update tasks set is_seen = 0 where status = 'review';",
    "alter table agent_turns add column asked_at integer not null default 0;
     alter table agent_turns add column images integer not null default 0;
     alter table agent_turns add column attached text not null default '[]';
     alter table agent_turns add column made text not null default '[]';",
    "alter table projects add column is_gone integer not null default 0;
     alter table projects add column is_pinned integer not null default 0;
     alter table agents add column is_pinned integer not null default 0;
     alter table tasks add column is_pinned integer not null default 0;",
];

fn cannot_open(path: &Path, x: rusqlite::Error) -> Problem {
    let file = path.display();
    match x.sqlite_error_code() {
        Some(ErrorCode::NotADatabase | ErrorCode::DatabaseCorrupt) => {
            Reason::HistoryDamaged.with(file)
        }
        _ => Reason::HistoryUnreadable.with(format!("{file}: {x}")),
    }
}

type Outcome = Result<(), Box<dyn std::error::Error>>;

/// Through SQLite and not by copying the file: part of the data may still be in the "-wal" one.
fn back_up(c: &Connection, path: &Path, version: usize) -> Outcome {
    if !c.prepare("select 1 from sqlite_master")?.exists([])? {
        return Ok(());
    }
    let unfinished = path.with_extension("tmp");
    let _ = fs::remove_file(&unfinished);
    c.execute("vacuum into ?1", [unfinished.to_string_lossy()])?;
    Ok(fs::rename(&unfinished, path.with_extension(format!("v{version}.db")))?)
}

/// All the steps or none: halfway, neither the old program nor the new one could open it.
fn migrate(c: &mut Connection, steps: &[&str], version: usize) -> Outcome {
    // Off, so a step can rebuild a table. Inside a transaction this pragma does nothing.
    c.pragma_update(None, "foreign_keys", false)?;
    let t = c.transaction()?;
    for step in steps {
        t.execute_batch(step)?;
    }
    if t.prepare("pragma foreign_key_check")?.exists([])? {
        return Err("some rows would lose their project or their task".into());
    }
    t.pragma_update(None, "user_version", version as u32)?;
    Ok(t.commit()?)
}

impl Db {
    pub fn open(path: &Path) -> Res<Self> {
        Self::open_with(path, MIGRATIONS)
    }

    fn open_with(path: &Path, steps: &[&str]) -> Res<Self> {
        let unreadable = |x| cannot_open(path, x);
        let mut c = Connection::open(path).map_err(unreadable)?;
        let version: u32 =
            c.pragma_query_value(None, "user_version", |r| r.get(0)).map_err(unreadable)?;
        let version = version as usize;
        if version > steps.len() {
            return Err(Reason::HistoryNewer.into());
        }
        if version < steps.len() {
            back_up(&c, path, version).map_err(|x| Reason::HistoryBackup.with(x))?;
            migrate(&mut c, &steps[version..], steps.len())
                .map_err(|x| Reason::HistoryMigration.with(x))?;
        }
        c.execute_batch("pragma journal_mode = wal; pragma foreign_keys = on;")
            .map_err(unreadable)?;
        Ok(Self(c))
    }
}

#[cfg(test)]
mod tests;
