//! The history in SQLite: projects, tasks, turns and settings.

use crate::{Res, now};
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use std::path::Path;

pub struct Db(Connection);

#[derive(Serialize, Clone, Debug)]
pub struct Project {
    pub id: String,
    pub name: String,
    pub path: String,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    Queued,
    Running,
    Permission,
    Question,
    Review,
    Stopped,
    Done,
    Cancelled,
}

#[derive(Serialize, Clone, Debug)]
pub struct Task {
    pub id: String,
    pub project: String,
    pub title: String,
    pub status: Status,
    /// What the person is asked for, depending on the status.
    pub decision: serde_json::Value,
    pub branch: String,
    pub folder: String,
    pub base: String,
    pub session: String,
    pub session_started: bool,
    pub model: String,
    pub actual_model: String,
    pub effort: String,
    pub permissions: String,
    pub tokens: u64,
    pub added: u32,
    pub removed: u32,
    pub created_at: i64,
    /// When it entered this status.
    pub since: i64,
}

#[derive(Clone, Debug)]
pub struct Turn {
    pub id: String,
    pub instruction: String,
    pub images: u32,
    pub pid: u32,
    pub started_at: u64,
    pub closed: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default)]
pub struct Settings {
    pub theme: String,
    pub density: String,
    pub model: String,
    pub effort: String,
    pub permissions: String,
    pub max_running: usize,
    pub permission_hours: u64,
    pub editor: String,
    pub claude: String,
    pub notify_decision: bool,
    pub notify_done: bool,
    pub notify_error: bool,
    pub sidebar_width: u32,
    pub details_width: u32,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            theme: "dark".into(),
            density: "comfortable".into(),
            model: "opus".into(),
            effort: String::new(),
            permissions: "default".into(),
            max_running: 4,
            permission_hours: 24,
            editor: "code".into(),
            claude: String::new(),
            notify_decision: true,
            notify_done: true,
            notify_error: true,
            sidebar_width: 236,
            details_width: 380,
        }
    }
}

#[derive(Serialize, Clone, Debug)]
pub struct AllowedCommand {
    pub project: String,
    pub command: String,
}

const TASK_COLUMNS: &str = "id, project, title, status, decision, branch, folder, base, session, session_started, model, actual_model, \
effort, permissions, (select coalesce(sum(tokens), 0) from turns where task = tasks.id), added, removed, created_at, since";

fn db_error(x: rusqlite::Error) -> String {
    format!("Error del historial: {x}")
}

fn status_text(s: Status) -> String {
    serde_json::to_value(s).ok().and_then(|v| v.as_str().map(str::to_owned)).unwrap_or_default()
}

fn read_task(r: &Row) -> rusqlite::Result<Task> {
    let (status, decision): (String, String) = (r.get(3)?, r.get(4)?);
    Ok(Task {
        id: r.get(0)?,
        project: r.get(1)?,
        title: r.get(2)?,
        status: serde_json::from_value(status.into()).unwrap_or(Status::Stopped),
        decision: serde_json::from_str(&decision).unwrap_or_default(),
        branch: r.get(5)?,
        folder: r.get(6)?,
        base: r.get(7)?,
        session: r.get(8)?,
        session_started: r.get(9)?,
        model: r.get(10)?,
        actual_model: r.get(11)?,
        effort: r.get(12)?,
        permissions: r.get(13)?,
        tokens: r.get::<_, i64>(14)? as u64,
        added: r.get(15)?,
        removed: r.get(16)?,
        created_at: r.get(17)?,
        since: r.get(18)?,
    })
}

fn read_turn(r: &Row) -> rusqlite::Result<Turn> {
    Ok(Turn {
        id: r.get(0)?,
        instruction: r.get(1)?,
        images: r.get(2)?,
        pid: r.get(3)?,
        started_at: r.get::<_, i64>(4)? as u64,
        closed: r.get(5)?,
    })
}

impl Db {
    pub fn open(path: &Path) -> Res<Self> {
        let c = Connection::open(path).map_err(db_error)?;
        c.execute_batch(
            "pragma journal_mode = wal; pragma foreign_keys = on;
             create table if not exists projects (id text primary key, name text not null, path text not null unique);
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
        )
        .map_err(db_error)?;
        Ok(Self(c))
    }

    pub fn data<T: DeserializeOwned>(&self, key: &str) -> Option<T> {
        let t: String =
            self.0.query_row("select value from data where name = ?1", [key], |r| r.get(0)).ok()?;
        serde_json::from_str(&t).ok()
    }

    pub fn set_data(&self, key: &str, value: &impl Serialize) -> Res<()> {
        let t = serde_json::to_string(value).map_err(|x| x.to_string())?;
        self.0
            .execute("insert or replace into data values (?1, ?2)", [key, &t])
            .map_err(db_error)
            .map(drop)
    }

    pub fn settings(&self) -> Settings {
        self.data("settings").unwrap_or_default()
    }

    pub fn projects(&self) -> Res<Vec<Project>> {
        let mut q = self
            .0
            .prepare("select id, name, path from projects order by name collate nocase")
            .map_err(db_error)?;
        let v = q
            .query_map([], |r| Ok(Project { id: r.get(0)?, name: r.get(1)?, path: r.get(2)? }))
            .map_err(db_error)?;
        v.collect::<Result<_, _>>().map_err(db_error)
    }

    pub fn add_project(&self, p: &Project) -> Res<()> {
        self.0
            .execute(
                "insert or ignore into projects values (?1, ?2, ?3)",
                [&p.id, &p.name, &p.path],
            )
            .map_err(db_error)
            .map(drop)
    }

    pub fn tasks(&self) -> Res<Vec<Task>> {
        let mut q = self
            .0
            .prepare(&format!("select {TASK_COLUMNS} from tasks order by since desc"))
            .map_err(db_error)?;
        q.query_map([], read_task).map_err(db_error)?.collect::<Result<_, _>>().map_err(db_error)
    }

    pub fn task(&self, id: &str) -> Res<Task> {
        self.0
            .query_row(&format!("select {TASK_COLUMNS} from tasks where id = ?1"), [id], read_task)
            .optional()
            .map_err(db_error)?
            .ok_or_else(|| "Esa tarea ya no existe.".into())
    }

    pub fn create_task(&self, t: &Task) -> Res<()> {
        self.0
            .execute(
                "insert into tasks (id, project, title, status, branch, folder, base, session, model, effort, permissions, created_at, since)
                 values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12)",
                params![t.id, t.project, t.title, status_text(t.status), t.branch, t.folder, t.base, t.session, t.model, t.effort, t.permissions, t.created_at],
            )
            .map_err(db_error)
            .map(drop)
    }

    /// "since" only moves when the status or the decision is a different one.
    pub fn set_status(&self, id: &str, status: Status, decision: &serde_json::Value) -> Res<bool> {
        self.0
            .execute(
                "update tasks set status = ?2, decision = ?3, since = ?4 where id = ?1 and (status <> ?2 or decision <> ?3)",
                params![id, status_text(status), decision.to_string(), now()],
            )
            .map_err(db_error)
            .map(|n| n > 0)
    }

    pub fn set_options(&self, id: &str, model: &str, effort: &str, permissions: &str) -> Res<()> {
        self.0
            .execute(
                "update tasks set model = ?2, effort = ?3, permissions = ?4 where id = ?1",
                [id, model, effort, permissions],
            )
            .map_err(db_error)
            .map(drop)
    }

    pub fn mark_session_started(&self, id: &str, model: &str) -> Res<bool> {
        self.0
            .execute("update tasks set session_started = 1, actual_model = ?2 where id = ?1 and (session_started = 0 or actual_model <> ?2)", [id, model])
            .map_err(db_error)
            .map(|n| n > 0)
    }

    pub fn set_counts(&self, id: &str, added: u32, removed: u32) -> Res<bool> {
        self.0
            .execute(
                "update tasks set added = ?2, removed = ?3 where id = ?1 and (added <> ?2 or removed <> ?3)",
                params![id, added, removed],
            )
            .map_err(db_error)
            .map(|n| n > 0)
    }

    pub fn turns(&self, task: &str) -> Res<Vec<Turn>> {
        let mut q = self
            .0
            .prepare("select id, instruction, images, pid, started_at, closed from turns where task = ?1 order by n")
            .map_err(db_error)?;
        q.query_map([task], read_turn)
            .map_err(db_error)?
            .collect::<Result<_, _>>()
            .map_err(db_error)
    }

    pub fn create_turn(&self, task: &str, t: &Turn) -> Res<()> {
        self.0
            .execute(
                "insert into turns (id, task, instruction, images) values (?1, ?2, ?3, ?4)",
                params![t.id, task, t.instruction, t.images],
            )
            .map_err(db_error)
            .map(drop)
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

    pub fn allowed(&self) -> Res<Vec<AllowedCommand>> {
        let mut q = self
            .0
            .prepare("select project, command from allowed order by command")
            .map_err(db_error)?;
        q.query_map([], |r| Ok(AllowedCommand { project: r.get(0)?, command: r.get(1)? }))
            .map_err(db_error)?
            .collect::<Result<_, _>>()
            .map_err(db_error)
    }

    pub fn allow(&self, project: &str, command: &str) -> Res<()> {
        self.0
            .execute("insert or ignore into allowed values (?1, ?2)", [project, command])
            .map_err(db_error)
            .map(drop)
    }

    pub fn revoke(&self, project: &str, command: &str) -> Res<()> {
        self.0
            .execute("delete from allowed where project = ?1 and command = ?2", [project, command])
            .map_err(db_error)
            .map(drop)
    }
}
