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
mod tests {
    use super::*;
    use crate::{
        ai::Ai,
        common::TestFolder,
        db::{Status, TASK_COLUMNS},
    };
    use std::path::PathBuf;

    /// Version 1 as it was published, written out: it must not follow the code of today.
    const VERSION_1: &str = "
        create table projects (id text primary key, name text not null, path text not null unique);
        create table tasks (
          id text primary key, project text not null references projects (id), title text not null,
          status text not null, decision text not null default 'null', branch text not null, folder text not null,
          base text not null, session text not null, session_started integer not null default 0, model text not null,
          actual_model text not null default '', effort text not null, permissions text not null,
          added integer not null default 0, removed integer not null default 0, created_at integer not null, since integer not null);
        create table turns (
          n integer primary key autoincrement, id text not null unique, task text not null references tasks (id),
          instruction text not null, images integer not null default 0, pid integer not null default 0,
          started_at integer not null default 0, closed integer not null default 0, tokens integer not null default 0);
        create table allowed (project text not null references projects (id), command text not null, primary key (project, command));
        create table data (name text primary key, value text not null);
        insert into projects values ('p1', 'shop', 'C:/shop');
        insert into tasks (id, project, title, status, branch, folder, base, session, model, effort, permissions, created_at, since)
          values ('t1', 'p1', 'Fix the cart', 'review', 'lacrax/fix', 'C:/w', 'abc', 's1', 'opus', '', 'default', 1, 1);
        insert into turns (id, task, instruction, tokens) values ('r1', 't1', 'Fix the cart', 42);
        insert into allowed values ('p1', 'pnpm test');
        insert into data values ('settings', '{\"theme\":\"light\"}');";

    const ADD_NOTE: &str = "alter table tasks add column note text not null default 'none';";

    struct History(TestFolder);

    impl History {
        fn empty() -> Self {
            Self(TestFolder::new())
        }
        fn version_1(number: u32) -> Self {
            let h = Self::empty();
            let c = Connection::open(h.path()).unwrap();
            c.execute_batch("pragma journal_mode = wal;").unwrap();
            c.execute_batch(VERSION_1).unwrap();
            c.pragma_update(None, "user_version", number).unwrap();
            h
        }
        fn path(&self) -> PathBuf {
            self.0.join("lacrax.db")
        }
        fn open(&self, steps: &[&str]) -> Res<Db> {
            Db::open_with(&self.path(), steps)
        }
        fn files(&self) -> Vec<String> {
            let mut v: Vec<_> = fs::read_dir(&*self.0)
                .unwrap()
                .map(|x| x.unwrap().file_name().into_string().unwrap())
                .collect();
            v.sort();
            v
        }
    }

    fn version(c: &Connection) -> u32 {
        c.pragma_query_value(None, "user_version", |r| r.get(0)).unwrap()
    }

    fn has_note(c: &Connection) -> bool {
        c.prepare("select note from tasks").is_ok()
    }

    fn assert_nothing_lost(db: &Db) {
        // With its own words: a history of before has not the columns of today.
        let ask = "select title, status, (select sum(tokens) from turns where task = tasks.id) from tasks";
        let read = |r: &rusqlite::Row| Ok((r.get(0)?, r.get(1)?, r.get(2)?));
        let t: (String, String, u32) = db.0.query_row(ask, [], read).unwrap();
        assert_eq!(t, ("Fix the cart".into(), "review".into(), 42));
        let path = "select path from projects where id = 'p1'";
        let path: String = db.0.query_row(path, [], |r| r.get(0)).unwrap();
        assert_eq!(path, "C:/shop");
        assert_eq!(db.allowed().unwrap()[0].command, "pnpm test");
        assert_eq!(db.settings().theme, "light");
    }

    #[test]
    fn a_new_history_is_born_in_the_last_version() {
        let h = History::empty();
        for _ in 0..2 {
            let db = h.open(&[MIGRATIONS[0], ADD_NOTE]).unwrap();
            assert_eq!((version(&db.0), has_note(&db.0)), (2, true));
        }
        assert_eq!(h.files(), ["lacrax.db"], "there was nothing to back up");
    }

    #[test]
    fn version_1_opens_with_the_program_of_today() {
        for number in [0, 1] {
            let h = History::version_1(number);
            let db = Db::open(&h.path()).unwrap();
            assert_eq!(version(&db.0) as usize, MIGRATIONS.len());
            assert_nothing_lost(&db);
            // Of before anybody could merge, discard or publish from here.
            let t = db.task("t1").unwrap();
            assert_eq!([t.started_from, t.merged_into, t.pull_request, t.uploaded], [""; 4]);
            assert!(!t.discarded);
            // And when there was only one AI, and nothing to wait for.
            assert_eq!((t.ai, t.starts_at), (Ai::Claude, 0));
            // And before there were agents, or anything to repeat.
            assert!(t.agent.is_empty() && db.plugin_of("t1").unwrap().is_empty());
            assert!(db.agents().unwrap().is_empty() && db.saved_tasks().unwrap().is_empty());
            // And before anything but an image could be attached.
            assert!(db.turns("t1").unwrap()[0].attached.is_empty());
        }
    }

    #[test]
    fn an_agent_of_before_goes_on_with_claude() {
        let h = History::version_1(1);
        // The version where agents were born, and only Claude could be one of them.
        let old = h.open(&MIGRATIONS[..6]).unwrap();
        let sql = "insert into agents (id, name, job, about, face, model, effort, permissions, is_draft, created_at)
             values ('a1', 'Mara', 'Texts', '', 'a1', 'haiku', 'low', 'plan', 0, 1)";
        old.0.execute(sql, []).unwrap();
        drop(old);
        let db = Db::open(&h.path()).unwrap();
        assert_nothing_lost(&db);
        let a = db.agent("a1").unwrap().unwrap();
        assert_eq!((a.ai, a.name.as_str(), a.model.as_str()), (Ai::Claude, "Mara", "haiku"));
        assert_eq!((a.effort.as_str(), a.permissions.as_str(), a.is_draft), ("low", "plan", false));
    }

    #[test]
    fn a_long_history_is_never_read_whole_for_each_task() {
        let h = History::version_1(1);
        let db = Db::open(&h.path()).unwrap();
        let ask = format!("explain query plan select {TASK_COLUMNS} from tasks");
        let mut q = db.0.prepare(&ask).unwrap();
        let plan: Vec<String> =
            q.query_map([], |r| r.get("detail")).unwrap().map(Result::unwrap).collect();
        assert!(plan.iter().any(|x| x.contains("SEARCH turns USING INDEX")), "{plan:?}");
    }

    #[test]
    fn the_watcher_gets_only_what_an_agent_has() {
        let h = History::version_1(1);
        let db = Db::open(&h.path()).unwrap();
        let every = [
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
        for status in every {
            db.set_status("t1", status, &serde_json::Value::Null).unwrap();
            assert_eq!(db.open_tasks().unwrap().len(), status.is_open() as usize, "{status:?}");
        }
    }

    #[test]
    fn what_was_finished_before_still_waits_to_be_seen() {
        for (status, is_seen) in [("review", false), ("done", true), ("idle", true)] {
            let h = History::version_1(1);
            let c = Connection::open(h.path()).unwrap();
            c.execute("update tasks set status = ?1", [status]).unwrap();
            drop(c);
            let db = Db::open(&h.path()).unwrap();
            assert_eq!(db.task("t1").unwrap().is_seen, is_seen, "{status}");
        }
    }

    #[test]
    fn what_was_asked_to_build_an_agent_before_is_still_there() {
        let h = History::version_1(1);
        drop(h.open(&MIGRATIONS[..10]).unwrap());
        let c = Connection::open(h.path()).unwrap();
        c.execute_batch(
            "insert into agents (id, name, job, about, face, ai, model, effort, permissions, created_at)
               values ('a1', 'Mara', '', '', 'a1', 'claude', '', '', 'default', 1);
             insert into agent_turns (id, agent, ai, instruction, pid, started_at, closed, answer)
               values ('r1', 'a1', 'claude', 'Writes for the shop', 1, 1, 1, 'Here she is.');",
        )
        .unwrap();
        drop(c);
        let turns = Db::open(&h.path()).unwrap().agent_turns("a1").unwrap();
        let [turn] = &turns[..] else { panic!("{turns:?}") };
        assert_eq!(
            (turn.instruction.as_str(), turn.answer.as_str()),
            ("Writes for the shop", "Here she is.")
        );
        assert_eq!((turn.asked_at, turn.images, turn.attached.len()), (0, 0, 0));
    }

    #[test]
    fn what_was_there_before_is_in_its_place_and_nothing_is_pinned() {
        let h = History::version_1(1);
        let old = h.open(&MIGRATIONS[..11]).unwrap();
        let sql = "insert into agents (id, name, job, about, face, model, effort, permissions, is_draft, created_at)
             values ('a1', 'Mara', 'Texts', '', 'a1', 'haiku', 'low', 'plan', 0, 1)";
        old.0.execute(sql, []).unwrap();
        drop(old);
        let db = Db::open(&h.path()).unwrap();
        assert_nothing_lost(&db);
        let is_pinned = [
            db.project("p1").unwrap().is_pinned,
            db.agent("a1").unwrap().unwrap().is_pinned,
            db.task("t1").unwrap().is_pinned,
        ];
        assert_eq!(is_pinned, [false; 3]);
    }

    #[test]
    fn each_step_runs_once_and_leaves_a_copy_of_before() {
        let h = History::version_1(1);
        // While someone else has it open, the latest change stays in the "-wal" file.
        let other = Connection::open(h.path()).unwrap();
        other.execute("insert into allowed values ('p1', 'recent')", []).unwrap();
        for _ in 0..2 {
            let db = h.open(&[MIGRATIONS[0], ADD_NOTE]).unwrap();
            assert_eq!((version(&db.0), has_note(&db.0)), (2, true));
            assert_nothing_lost(&db);
        }
        drop(other);
        assert_eq!(h.files(), ["lacrax.db", "lacrax.v1.db"]);
        let copy = Db(Connection::open(h.0.join("lacrax.v1.db")).unwrap());
        assert_eq!((version(&copy.0), has_note(&copy.0)), (1, false));
        assert_eq!(copy.allowed().unwrap().len(), 2, "the copy missed the latest change");
        assert_nothing_lost(&copy);
    }

    #[test]
    fn a_step_that_fails_leaves_the_history_as_it_was() {
        let h = History::version_1(1);
        let x = h.open(&[MIGRATIONS[0], ADD_NOTE, "alter table nowhere add column x;"]).err();
        assert_eq!(x.unwrap().reason, Reason::HistoryMigration);
        let db = h.open(&[MIGRATIONS[0]]).unwrap();
        assert_eq!((version(&db.0), has_note(&db.0)), (1, false));
        assert_nothing_lost(&db);
    }

    #[test]
    fn without_a_copy_nothing_is_migrated() {
        let h = History::version_1(1);
        fs::create_dir(h.0.join("lacrax.v1.db")).unwrap();
        let x = h.open(&[MIGRATIONS[0], ADD_NOTE]).err();
        assert_eq!(x.unwrap().reason, Reason::HistoryBackup);
        let c = Connection::open(h.path()).unwrap();
        assert_eq!((version(&c), has_note(&c)), (1, false));
    }

    #[test]
    fn a_newer_history_is_refused_untouched() {
        let h = History::version_1(MIGRATIONS.len() as u32 + 1);
        let before = fs::read(h.path()).unwrap();
        let x = Db::open(&h.path()).err();
        assert_eq!(x.unwrap().reason, Reason::HistoryNewer);
        assert_eq!(h.files(), ["lacrax.db"]);
        assert!(fs::read(h.path()).unwrap() == before, "the file changed");
    }

    #[test]
    fn a_step_can_rebuild_a_table_that_others_point_to() {
        let rebuild = "create table new_projects (id text primary key, name text not null, path text not null unique, color text);
             insert into new_projects select id, name, path, null from projects;
             drop table projects;
             alter table new_projects rename to projects;";
        let h = History::version_1(1);
        let db = h.open(&[MIGRATIONS[0], rebuild]).unwrap();
        assert_nothing_lost(&db);
        assert!(db.allow("missing", "ls").is_err(), "references are checked again");
        drop(db);

        let h = History::version_1(1);
        assert!(h.open(&[MIGRATIONS[0], "delete from projects;"]).is_err(), "left loose tasks");
        assert_nothing_lost(&h.open(&[MIGRATIONS[0]]).unwrap());
    }

    #[test]
    fn a_damaged_history_says_so_and_where_it_is() {
        let h = History::empty();
        fs::write(h.path(), "not a database, just some text that is long enough").unwrap();
        let x = Db::open(&h.path()).err().unwrap();
        assert!(x.reason == Reason::HistoryDamaged && x.detail.contains("lacrax.db"), "{x:?}");

        let x = Db::open(&h.0).err().unwrap();
        assert_eq!(x.reason, Reason::HistoryUnreadable);
    }
}
