//! The tasks, also those that are chats.

use super::{Db, Decision, ModelRecord, Status, Task, ai, from_json};
use crate::common::{Reason, Res, now};
use rusqlite::{Row, params};
use serde_json::json;

const TASKS: &str = "select id, project, title, is_named, status, decision, branch, folder, base, session, session_started, \
ai, agent, model, actual_model, effort, permissions, (select coalesce(sum(tokens), 0) from turns where task = tasks.id) as tokens, \
files, added, removed, created_at, since, is_seen, is_pinned, starts_at, started_from, merged_into, discarded, pull_request, uploaded from tasks";

fn status_text(s: Status) -> String {
    serde_json::to_value(s).ok().and_then(|v| v.as_str().map(str::to_owned)).unwrap_or_default()
}

fn read_task(r: &Row) -> rusqlite::Result<Task> {
    let status: String = r.get("status")?;
    Ok(Task {
        id: r.get("id")?,
        project: r.get("project")?,
        title: r.get("title")?,
        is_named: r.get("is_named")?,
        status: serde_json::from_value(status.into()).unwrap_or(Status::Stopped),
        decision: from_json(r, "decision")?,
        branch: r.get("branch")?,
        folder: r.get("folder")?,
        base: r.get("base")?,
        session: r.get("session")?,
        session_started: r.get("session_started")?,
        ai: ai(r)?,
        agent: r.get("agent")?,
        model: r.get("model")?,
        actual_model: r.get("actual_model")?,
        effort: r.get("effort")?,
        permissions: r.get("permissions")?,
        tokens: r.get::<_, i64>("tokens")? as u64,
        files: r.get("files")?,
        added: r.get("added")?,
        removed: r.get("removed")?,
        created_at: r.get("created_at")?,
        since: r.get("since")?,
        is_seen: r.get("is_seen")?,
        is_pinned: r.get("is_pinned")?,
        starts_at: r.get("starts_at")?,
        started_from: r.get("started_from")?,
        merged_into: r.get("merged_into")?,
        discarded: r.get("discarded")?,
        pull_request: r.get("pull_request")?,
        uploaded: r.get("uploaded")?,
        doing: None,
    })
}

impl Db {
    pub fn tasks(&self) -> Res<Vec<Task>> {
        self.all(&format!("{TASKS} order by since desc"), [], read_task)
    }

    /// Those an agent has or is about to, the oldest first: all the watcher has to look at.
    pub fn open_tasks(&self) -> Res<Vec<Task>> {
        let open = "where status in ('queued', 'running', 'permission') order by since, rowid";
        self.all(&format!("{TASKS} {open}"), [], read_task)
    }

    pub fn task(&self, id: &str) -> Res<Task> {
        let task = self.one(&format!("{TASKS} where id = ?1"), [id], read_task)?;
        task.ok_or(Reason::TaskMissing.into())
    }

    /// Whether some work of it is not in its branch yet, or waits for something.
    pub fn has_unfinished(&self, project: &str) -> Res<bool> {
        let ask = "select 1 from tasks where project = ?1 and status not in ('done', 'cancelled')";
        self.exists(ask, [project])
    }

    pub fn create_task(&self, t: &Task) -> Res<()> {
        self.change(
            "insert into tasks (id, project, title, status, branch, folder, base, session, model, effort, permissions, created_at, since, started_from, ai, agent, is_named)
             values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12, ?13, ?14, ?15, ?16)",
            params![t.id, t.project, t.title, status_text(t.status), t.branch, t.folder, t.base, t.session, t.model, t.effort, t.permissions, t.created_at, t.started_from, t.ai.as_str(), t.agent, t.is_named],
        )
    }

    /// Only if nobody has given it one: false when it came late.
    pub fn name_task(&self, id: &str, title: &str) -> Res<bool> {
        self.did_change(
            "update tasks set title = ?2, is_named = 1 where id = ?1 and is_named = 0",
            [id, title],
        )
    }

    pub fn rename_task(&self, id: &str, title: &str) -> Res<()> {
        self.change("update tasks set title = ?2, is_named = 1 where id = ?1", [id, title])
    }

    /// With all that was said in it, or nothing at all.
    pub fn delete_task(&self, id: &str) -> Res<()> {
        self.together(|| {
            self.change("delete from turns where task = ?1", [id])?;
            self.change("delete from tasks where id = ?1", [id])
        })
    }

    /// "since" only moves when the status or the decision is a different one, new to the person.
    pub fn set_status(&self, id: &str, status: Status, decision: Option<&Decision>) -> Res<bool> {
        // Compared as text: through a `Value` its keys stay in the order they always had.
        let decision = json!(decision).to_string();
        self.did_change(
            "update tasks set status = ?2, decision = ?3, since = ?4, is_seen = 0 where id = ?1 and (status <> ?2 or decision <> ?3)",
            params![id, status_text(status), decision, now()],
        )
    }

    /// The person had it in front. False when they already had.
    pub fn see(&self, id: &str) -> Res<bool> {
        self.did_change("update tasks set is_seen = 1 where id = ?1 and is_seen = 0", [id])
    }

    /// Where its work is now, besides its branch. Empty when it is nowhere else.
    pub fn set_merged(&self, id: &str, into: &str) -> Res<()> {
        self.change("update tasks set merged_into = ?2 where id = ?1", [id, into])
    }

    /// Where its pull request is, and how far its branch was uploaded.
    pub fn set_pull(&self, id: &str, url: &str, uploaded: &str) -> Res<()> {
        self.change(
            "update tasks set pull_request = ?2, uploaded = ?3 where id = ?1",
            [id, url, uploaded],
        )
    }

    /// It stays in the history, to read what was said.
    pub fn discard(&self, id: &str) -> Res<()> {
        self.change(
            "update tasks set discarded = 1, status = ?2, decision = 'null', files = 0, added = 0, removed = 0, since = ?3 where id = ?1",
            params![id, status_text(Status::Cancelled), now()],
        )
    }

    /// Until when it waits in the queue. With 0, only for its turn.
    pub fn set_start(&self, id: &str, starts_at: i64) -> Res<()> {
        self.change("update tasks set starts_at = ?2 where id = ?1", params![id, starts_at])
    }

    pub fn set_options(&self, id: &str, model: &str, effort: &str, permissions: &str) -> Res<()> {
        self.change(
            "update tasks set model = ?2, effort = ?3, permissions = ?4 where id = ?1",
            [id, model, effort, permissions],
        )
    }

    /// `session` is empty when it was Lacrax who named it.
    pub fn mark_session_started(&self, t: &Task, model: &str, session: &str) -> Res<bool> {
        let session = if session.is_empty() { &t.session } else { session };
        if t.session_started && t.actual_model == model && t.session == session {
            return Ok(false);
        }
        self.did_change(
            "update tasks set session_started = 1, actual_model = ?2, session = ?3 where id = ?1",
            [t.id.as_str(), model, session],
        )
    }

    pub fn set_counts(&self, id: &str, files: u32, added: u32, removed: u32) -> Res<()> {
        self.change(
            "update tasks set files = ?2, added = ?3, removed = ?4 where id = ?1",
            params![id, files, added, removed],
        )
    }

    pub fn set_base(&self, id: &str, base: &str) -> Res<()> {
        self.change("update tasks set base = ?2 where id = ?1", [id, base])
    }

    /// The agent of a task as it was when it was asked: what changed later is not for it.
    pub fn plugin_of(&self, task: &str) -> Res<String> {
        let plugin = self.one("select plugin from tasks where id = ?1", [task], |r| r.get(0))?;
        plugin.ok_or(Reason::TaskMissing.into())
    }

    pub fn set_plugin(&self, task: &str, plugin: &str) -> Res<()> {
        self.change("update tasks set plugin = ?2 where id = ?1", [task, plugin])
    }

    /// How each model has done with the tasks the person marked as done.
    pub fn model_records(&self) -> Res<Vec<ModelRecord>> {
        let ask = "select actual_model as model, count(*) as tasks, sum(1 = (select count(*) from turns where task = tasks.id)) as first_try
             from tasks where status = 'done' and actual_model <> '' and project <> '' group by actual_model";
        self.all(ask, [], |r| {
            Ok(ModelRecord {
                model: r.get("model")?,
                tasks: r.get("tasks")?,
                first_try: r.get("first_try")?,
            })
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Project;
    use std::path::Path;

    const EVERY_STATUS: [Status; 10] = [
        Status::Queued,
        Status::Running,
        Status::Permission,
        Status::Question,
        Status::Review,
        Status::Stopped,
        Status::Limit,
        Status::Idle,
        Status::Done,
        Status::Cancelled,
    ];

    fn with_a_task() -> Db {
        let db = Db::open(Path::new(":memory:")).unwrap();
        let (id, path) = ("p1".to_owned(), "C:/shop".to_owned());
        db.add_project(&Project { id, name: "shop".into(), path, is_pinned: false }).unwrap();
        let task = Task { id: "t1".into(), project: "p1".into(), ..Default::default() };
        db.create_task(&task).unwrap();
        db
    }

    #[test]
    fn a_long_history_is_never_read_whole_for_each_task() {
        let ask = format!("explain query plan {TASKS}");
        let plan = with_a_task().all(&ask, [], |r| r.get::<_, String>("detail")).unwrap();
        assert!(plan.iter().any(|x| x.contains("SEARCH turns USING INDEX")), "{plan:?}");
    }

    #[test]
    fn the_watcher_gets_only_what_an_agent_has() {
        let db = with_a_task();
        for status in EVERY_STATUS {
            db.set_status("t1", status, None).unwrap();
            assert_eq!(db.open_tasks().unwrap().len(), status.is_open() as usize, "{status:?}");
        }
    }

    #[test]
    fn a_project_has_something_unfinished_until_its_tasks_are_closed() {
        let db = with_a_task();
        for status in EVERY_STATUS {
            db.set_status("t1", status, None).unwrap();
            assert_eq!(db.has_unfinished("p1").unwrap(), !status.is_closed(), "{status:?}");
            assert!(!db.has_unfinished("another").unwrap());
        }
    }
}
