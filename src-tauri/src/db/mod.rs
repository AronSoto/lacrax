//! The history in SQLite: projects, tasks, turns and settings.

use crate::{
    ai::Ai,
    common::{Problem, Reason, Res, now},
};
mod agents;
mod history;
mod key;
mod records;

pub use key::Key;
pub use records::*;
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Serialize, de::DeserializeOwned};
use serde_json::json;

pub struct Db(Connection);

const TASK_COLUMNS: &str = "id, project, title, status, decision, branch, folder, base, session, session_started, model, actual_model, \
effort, permissions, (select coalesce(sum(tokens), 0) from turns where task = tasks.id), added, removed, created_at, since, started_from, merged_into, discarded, files, pull_request, uploaded, ai, starts_at, agent, is_named, is_seen, is_pinned";

fn db_error(x: rusqlite::Error) -> Problem {
    Reason::HistoryError.with(x)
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
        started_from: r.get(19)?,
        merged_into: r.get(20)?,
        discarded: r.get(21)?,
        files: r.get(22)?,
        pull_request: r.get(23)?,
        uploaded: r.get(24)?,
        ai: Ai::from_text(&r.get::<_, String>(25)?).unwrap_or_default(),
        starts_at: r.get(26)?,
        agent: r.get(27)?,
        is_named: r.get(28)?,
        is_seen: r.get(29)?,
        is_pinned: r.get(30)?,
        doing: None,
    })
}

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
    pub fn data<T: DeserializeOwned>(&self, key: Key) -> Option<T> {
        let t: String = self
            .0
            .query_row("select value from data where name = ?1", [key.name()], |r| r.get(0))
            .ok()?;
        serde_json::from_str(&t).ok()
    }

    pub fn set_data(&self, key: Key, value: &impl Serialize) -> Res<()> {
        let t = serde_json::to_string(value).map_err(|x| Reason::HistoryError.with(x))?;
        self.0
            .execute("insert or replace into data values (?1, ?2)", [key.name(), &t])
            .map_err(db_error)
            .map(drop)
    }

    pub fn settings(&self) -> Settings {
        self.data(Key::Settings).unwrap_or_default()
    }

    /// Those that the person has in Lacrax: neither one they took out, nor the one of the chats.
    pub fn projects(&self) -> Res<Vec<Project>> {
        let ask = "select id, name, path, is_pinned from projects where id <> '' and is_gone = 0 order by name collate nocase";
        let mut q = self.0.prepare(ask).map_err(db_error)?;
        let read = |r: &Row| {
            Ok(Project { id: r.get(0)?, name: r.get(1)?, path: r.get(2)?, is_pinned: r.get(3)? })
        };
        q.query_map([], read).map_err(db_error)?.collect::<Result<_, _>>().map_err(db_error)
    }

    pub fn project(&self, id: &str) -> Res<Project> {
        let project = self.projects()?.into_iter().find(|p| p.id == id);
        project.ok_or(Reason::ProjectMissing.into())
    }

    /// Where a project is, also one that was taken out: a copy of its tasks may still be there.
    pub fn repo(&self, project: &str) -> Res<String> {
        self.0
            .query_row("select path from projects where id = ?1 and id <> ''", [project], |r| {
                r.get(0)
            })
            .optional()
            .map_err(db_error)?
            .ok_or(Reason::ProjectMissing.into())
    }

    /// One that was here before comes back as it was, with its tasks.
    pub fn add_project(&self, p: &Project) -> Res<()> {
        self.0
            .execute(
                "insert into projects (id, name, path) values (?1, ?2, ?3)
                 on conflict (path) do update set is_gone = 0",
                [&p.id, &p.name, &p.path],
            )
            .map_err(db_error)
            .map(drop)
    }

    /// Nothing of it is deleted but what it could run without asking: back, it asks again.
    pub fn remove_project(&self, id: &str) -> Res<()> {
        let t = self.0.unchecked_transaction().map_err(db_error)?;
        t.execute("delete from allowed where project = ?1", [id]).map_err(db_error)?;
        t.execute("update projects set is_gone = 1 where id = ?1", [id]).map_err(db_error)?;
        t.commit().map_err(db_error)
    }

    pub fn rename_project(&self, id: &str, name: &str) -> Res<()> {
        self.0
            .execute("update projects set name = ?2 where id = ?1", [id, name])
            .map_err(db_error)
            .map(drop)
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

    /// Those whose work is not in their branch yet, or that wait for something.
    pub fn unfinished(&self, project: &str) -> Res<usize> {
        let tasks = self.tasks()?;
        Ok(tasks.iter().filter(|t| t.project == project && !t.status.is_closed()).count())
    }

    pub fn tasks(&self) -> Res<Vec<Task>> {
        self.read_tasks("order by since desc")
    }

    /// Those an agent has or is about to, the oldest first: all the watcher has to look at.
    pub fn open_tasks(&self) -> Res<Vec<Task>> {
        self.read_tasks("where status in ('queued', 'running', 'permission') order by since, rowid")
    }

    fn read_tasks(&self, which: &str) -> Res<Vec<Task>> {
        let mut q = self
            .0
            .prepare_cached(&format!("select {TASK_COLUMNS} from tasks {which}"))
            .map_err(db_error)?;
        q.query_map([], read_task).map_err(db_error)?.collect::<Result<_, _>>().map_err(db_error)
    }

    pub fn task(&self, id: &str) -> Res<Task> {
        self.0
            .query_row(&format!("select {TASK_COLUMNS} from tasks where id = ?1"), [id], read_task)
            .optional()
            .map_err(db_error)?
            .ok_or(Reason::TaskMissing.into())
    }

    pub fn create_task(&self, t: &Task) -> Res<()> {
        self.0
            .execute(
                "insert into tasks (id, project, title, status, branch, folder, base, session, model, effort, permissions, created_at, since, started_from, ai, agent, is_named)
                 values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12, ?13, ?14, ?15, ?16)",
                params![t.id, t.project, t.title, status_text(t.status), t.branch, t.folder, t.base, t.session, t.model, t.effort, t.permissions, t.created_at, t.started_from, t.ai.as_str(), t.agent, t.is_named],
            )
            .map_err(db_error)
            .map(drop)
    }

    /// Only if nobody has given it one: false when it came late.
    pub fn name_task(&self, id: &str, title: &str) -> Res<bool> {
        self.0
            .execute(
                "update tasks set title = ?2, is_named = 1 where id = ?1 and is_named = 0",
                [id, title],
            )
            .map_err(db_error)
            .map(|n| n > 0)
    }

    pub fn rename_task(&self, id: &str, title: &str) -> Res<()> {
        self.0
            .execute("update tasks set title = ?2, is_named = 1 where id = ?1", [id, title])
            .map_err(db_error)
            .map(drop)
    }

    /// With all that was said in it, or nothing at all.
    pub fn delete_task(&self, id: &str) -> Res<()> {
        let t = self.0.unchecked_transaction().map_err(db_error)?;
        t.execute("delete from turns where task = ?1", [id]).map_err(db_error)?;
        t.execute("delete from tasks where id = ?1", [id]).map_err(db_error)?;
        t.commit().map_err(db_error)
    }

    /// "since" only moves when the status or the decision is a different one, new to the person.
    pub fn set_status(&self, id: &str, status: Status, decision: &serde_json::Value) -> Res<bool> {
        self.0
            .execute(
                "update tasks set status = ?2, decision = ?3, since = ?4, is_seen = 0 where id = ?1 and (status <> ?2 or decision <> ?3)",
                params![id, status_text(status), decision.to_string(), now()],
            )
            .map_err(db_error)
            .map(|n| n > 0)
    }

    /// The person had it in front. False when they already had.
    pub fn see(&self, id: &str) -> Res<bool> {
        self.0
            .execute("update tasks set is_seen = 1 where id = ?1 and is_seen = 0", [id])
            .map_err(db_error)
            .map(|n| n > 0)
    }

    /// Where its work is now, besides its branch. Empty when it is nowhere else.
    pub fn set_merged(&self, id: &str, into: &str) -> Res<()> {
        self.0
            .execute("update tasks set merged_into = ?2 where id = ?1", [id, into])
            .map_err(db_error)
            .map(drop)
    }

    /// Where its pull request is, and how far its branch was uploaded.
    pub fn set_pull(&self, id: &str, url: &str, uploaded: &str) -> Res<()> {
        self.0
            .execute(
                "update tasks set pull_request = ?2, uploaded = ?3 where id = ?1",
                [id, url, uploaded],
            )
            .map_err(db_error)
            .map(drop)
    }

    /// It stays in the history, to read what was said.
    pub fn discard(&self, id: &str) -> Res<()> {
        self.0
            .execute(
                "update tasks set discarded = 1, status = ?2, decision = 'null', files = 0, added = 0, removed = 0, since = ?3 where id = ?1",
                params![id, status_text(Status::Cancelled), now()],
            )
            .map_err(db_error)
            .map(drop)
    }

    /// Until when it waits in the queue. With 0, only for its turn.
    pub fn set_start(&self, id: &str, starts_at: i64) -> Res<()> {
        self.0
            .execute("update tasks set starts_at = ?2 where id = ?1", params![id, starts_at])
            .map_err(db_error)
            .map(drop)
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

    /// `session` is empty when it was Lacrax who named it.
    pub fn mark_session_started(&self, id: &str, model: &str, session: &str) -> Res<bool> {
        let t = self.task(id)?;
        let session = if session.is_empty() { &t.session } else { session };
        if t.session_started && t.actual_model == model && t.session == session {
            return Ok(false);
        }
        self.0
            .execute(
                "update tasks set session_started = 1, actual_model = ?2, session = ?3 where id = ?1",
                [id, model, session],
            )
            .map_err(db_error)
            .map(|n| n > 0)
    }

    pub fn set_counts(&self, id: &str, files: u32, added: u32, removed: u32) -> Res<()> {
        self.0
            .execute(
                "update tasks set files = ?2, added = ?3, removed = ?4 where id = ?1",
                params![id, files, added, removed],
            )
            .map_err(db_error)
            .map(drop)
    }

    pub fn set_base(&self, id: &str, base: &str) -> Res<()> {
        self.0
            .execute("update tasks set base = ?2 where id = ?1", [id, base])
            .map_err(db_error)
            .map(drop)
    }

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

    /// How each model has done with the tasks the person marked as done.
    pub fn model_records(&self) -> Res<Vec<ModelRecord>> {
        let mut q = self
            .0
            .prepare(
                "select actual_model, count(*), sum(1 = (select count(*) from turns where task = tasks.id))
                 from tasks where status = 'done' and actual_model <> '' and project <> '' group by actual_model",
            )
            .map_err(db_error)?;
        q.query_map([], |r| {
            Ok(ModelRecord { model: r.get(0)?, tasks: r.get(1)?, first_try: r.get(2)? })
        })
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
