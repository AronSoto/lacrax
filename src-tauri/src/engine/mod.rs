//! Creates tasks, watches their processes and decides their status. Knows nothing of the window.

use crate::{
    ai::{self, Account, Ai, Limit, permissions},
    claude,
    common::{Log, Problem, Reason, Res, lock},
    db::{Agent, Db, Project, SavedTask, Settings, Status, Task, Turn},
    git,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    fs,
    panic::{AssertUnwindSafe, catch_unwind},
    path::{Path, PathBuf},
    sync::{
        Mutex, MutexGuard,
        atomic::{AtomicBool, Ordering},
    },
};
use uuid::Uuid;

mod agents;
mod chats;
mod conversation;
mod copies;
mod helper;
mod pulls;
mod turns;
mod watch;

pub use agents::{AgentPage, FileEdit, ProjectPage, Suggestion, Talk};
use conversation::Readers;
pub use copies::Loss;
pub use pulls::{ProjectRepo, PullCheck, PullOffer};

#[derive(Debug, Clone, PartialEq)]
pub enum Event {
    /// The task list or something in it changed.
    Tasks,
    /// There is something new in this task's conversation.
    Conversation(String),
    /// Whose account an AI works with, or what is left of its plan.
    Account,
    Notice(Notice),
    /// What this task asked for no longer waits: a notice of it would be old.
    Settled(String),
    /// Something failed behind the window, where nobody was waiting for an answer.
    Trouble(Problem),
}

/// Something the person should know, for the window to put in words.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Notice {
    pub task: String,
    pub title: String,
    /// The name of its project.
    pub project: String,
    pub ai: Ai,
    pub status: Status,
    #[cfg_attr(test, ts(type = "Decision | null"))]
    pub decision: Value,
}

/// The window of the plan that ran out, and when it is back.
#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct SpentLimit {
    pub limit: Limit,
}

/// What a finished task shows until the person closes it.
#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Review {
    pub summary: String,
}

#[derive(Deserialize, Clone, Debug)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ImageAttachment {
    pub mime: String,
    pub data: String,
}

#[derive(Deserialize, Clone, Debug, Default)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(default)]
pub struct Prompt {
    pub text: String,
    pub images: Vec<ImageAttachment>,
    /// Only for a new task: one that goes on keeps its own.
    pub ai: Ai,
    /// The same: who does it, if it is not the AI as it comes.
    pub agent: String,
    pub model: String,
    pub effort: String,
    pub permissions: String,
}

#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct AppState {
    pub projects: Vec<Project>,
    pub tasks: Vec<Task>,
    pub agents: Vec<Agent>,
    /// What the person keeps to ask for it again.
    pub saved: Vec<SavedTask>,
    pub settings: Settings,
    pub allowed: Vec<crate::db::AllowedCommand>,
    pub accounts: Vec<AiAccount>,
    /// What this version brings, until the person has seen it.
    pub news: Option<News>,
    /// The task that was open when an update closed the window.
    pub reopen: Option<String>,
    pub version: &'static str,
}

/// As each AI last said it.
#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct AiAccount {
    pub ai: Ai,
    pub account: Option<Account>,
    pub limits: Vec<Limit>,
}

/// What a version brings: for the first time it opens.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct News {
    pub version: String,
    /// The Highlights of its release, in English.
    pub notes: String,
}

impl News {
    /// Only for the version that is running: the installer may have failed.
    pub fn of(self, running: &str) -> Option<Self> {
        (self.version == running).then_some(self)
    }
}

pub struct Engine {
    home: PathBuf,
    program: PathBuf,
    db: Mutex<Db>,
    log: Log,
    reopen: Option<String>,
    readers: Mutex<Readers>,
    /// Whatever changes a task holds it, and reads the task after taking it: never before.
    step: Mutex<()>,
    /// Two tasks with the same name never pick the same branch.
    creating: Mutex<()>,
    /// The copies of closed tasks: taken before `step`, never after.
    copies: Mutex<()>,
    /// Two uploads of the same task never make two pull requests.
    publishing: Mutex<()>,
    /// Lacrax is closing for good: nothing else starts, and nobody is told.
    leaving: AtomicBool,
    notify: Box<dyn Fn(Event) + Send + Sync>,
}

impl Engine {
    pub fn new(
        home: PathBuf,
        program: PathBuf,
        notify: impl Fn(Event) + Send + Sync + 'static,
    ) -> Res<Self> {
        fs::create_dir_all(&home)
            .map_err(|e| Reason::HomeUnavailable.with(format!("{}: {e}", home.display())))?;
        let db = Db::open(&home.join("lacrax.db"))?;
        let in_use = helper::helpers_in_use(&home, &db);
        let program =
            helper::permission_helper(&home, &program, in_use.as_deref()).unwrap_or(program);
        // Only this once: the next time it opens on what waits for the person.
        let reopen = db.data("reopen");
        db.set_data("reopen", &())?;
        Ok(Self {
            reopen,
            log: Log::new(&home),
            home,
            program,
            db: Mutex::new(db),
            readers: Mutex::default(),
            step: Mutex::default(),
            creating: Mutex::default(),
            copies: Mutex::default(),
            publishing: Mutex::default(),
            leaving: AtomicBool::default(),
            notify: Box::new(notify),
        })
    }

    pub fn db(&self) -> MutexGuard<'_, Db> {
        lock(&self.db)
    }

    fn run(&self, turn: &str) -> PathBuf {
        self.home.join("runs").join(turn)
    }

    pub fn program(&self, ai: Ai) -> Res<PathBuf> {
        let settings = self.db().settings();
        ai.locate(match ai {
            Ai::Claude => &settings.claude,
            Ai::Codex => &settings.codex,
        })
    }

    /// Asks an AI for the account, its models and what is left of the plan.
    pub fn refresh_account(&self, ai: Ai) -> Res<()> {
        let (mut account, limits) = ai.account(&self.program(ai)?, &self.home)?;
        let is_back = {
            let db = self.db();
            let session: Session = db.data(kept(ai, "session")).unwrap_or_default();
            // One that ended still says whose it is. What is used of its plan proves it is back.
            account.signed_in &= session != Session::Ended || !limits.is_empty();
            let is_back = session != Session::Open && account.signed_in;
            if is_back {
                db.set_data(kept(ai, "session"), &Session::Open)?;
            }
            db.set_data(kept(ai, "account"), &account)?;
            db.set_data(kept(ai, "limits"), &limits)?;
            is_back
        };
        (self.notify)(Event::Account);
        if is_back {
            self.retry_signed_out(ai);
        }
        Ok(())
    }

    pub fn update_program(&self, ai: Ai) -> Res<()> {
        ai.update(&self.program(ai)?, &self.home)
    }

    /// Its program does it, in a window of its own: Lacrax finds out when the person comes back.
    pub fn sign_in(&self, ai: Ai) -> Res<()> {
        ai.sign_in(&self.program(ai)?)?;
        let db = self.db();
        if db.data(kept(ai, "session")) == Some(Session::Ended) {
            db.set_data(kept(ai, "session"), &Session::Opening)?;
        }
        Ok(())
    }

    pub fn load_state(&self) -> Res<AppState> {
        let mut tasks = self.db().tasks()?;
        for t in tasks.iter_mut().filter(|t| t.status == Status::Running) {
            t.doing = self.doing(&t.id);
        }
        let db = self.db();
        Ok(AppState {
            projects: db.projects()?,
            tasks,
            agents: db.agents()?,
            saved: db.saved_tasks()?,
            settings: db.settings(),
            allowed: db.allowed()?,
            accounts: Ai::ALL
                .map(|ai| AiAccount {
                    ai,
                    account: db.data(kept(ai, "account")),
                    limits: db.data(kept(ai, "limits")).unwrap_or_default(),
                })
                .into(),
            news: db.data::<News>("news").and_then(|n| n.of(env!("CARGO_PKG_VERSION"))),
            reopen: self.reopen.clone(),
            version: env!("CARGO_PKG_VERSION"),
        })
    }

    pub fn add_project(&self, folder: &Path) -> Res<Project> {
        let path = git::root(folder)?;
        let name = Path::new(&path)
            .file_name()
            .map_or_else(|| path.clone(), |n| n.to_string_lossy().into_owned());
        let db = self.db();
        db.add_project(&Project { id: Uuid::new_v4().to_string(), name, path: path.clone() })?;
        db.projects()?.into_iter().find(|p| p.path == path).ok_or(Reason::ProjectNotSaved.into())
    }

    pub fn answer(
        &self,
        id: &str,
        request: &str,
        allow: bool,
        message: Option<&str>,
        always: bool,
    ) -> Res<()> {
        let _step = self.lock_step();
        let t = self.db().task(id)?;
        if t.status != Status::Permission || t.decision["id"] != request {
            return Err(Reason::RequestGone.into());
        }
        let turn = self.last_turn(id)?;
        permissions::answer(&self.run(&turn.id), request, allow, message)?;
        if let (true, true, Some(c)) = (allow, always, t.decision["command"].as_str()) {
            self.db().allow(&t.project, c)?;
        }
        self.db().set_status(id, Status::Running, &Value::Null)?;
        (self.notify)(Event::Tasks);
        (self.notify)(Event::Settled(id.into()));
        Ok(())
    }

    pub fn stop(&self, id: &str) -> Res<()> {
        let _step = self.lock_step();
        self.stop_now(id)
    }

    /// The agents that are alive: at work, or waiting for a permission.
    pub fn active(&self) -> usize {
        let db = self.db();
        let open = db.open_tasks().unwrap_or_default();
        let building = db.open_agent_turns().map_or(0, |all| all.len());
        open.iter().filter(|t| t.status != Status::Queued).count() + building
    }

    /// Before Lacrax closes for good: no agent goes on where nobody would see it.
    pub fn stop_all(&self) {
        let _step = self.lock_step();
        // Each one that stops leaves room, and a task that waits its turn would take it.
        self.leaving.store(true, Ordering::Relaxed);
        self.guard("stopping everything", || {
            let open = self.db().open_tasks()?;
            for t in open.iter().filter(|t| t.status != Status::Queued) {
                self.guard(&format!("task {}", t.id), || {
                    // One that has just ended keeps its ending. If it cannot be read, it stops too.
                    let read = self.check(t);
                    self.stop_now(&t.id).and(read)
                });
            }
            self.stop_builders()
        });
    }

    /// When and what, the oldest first: never the detail, which can name what is private.
    pub fn last_problems(&self, most: usize) -> Vec<String> {
        self.log.last(most)
    }

    fn is_leaving(&self) -> bool {
        self.leaving.load(Ordering::Relaxed)
    }

    fn stop_now(&self, id: &str) -> Res<()> {
        let t = self.db().task(id)?;
        if !t.status.is_open() {
            return Ok(());
        }
        let turn = self.last_turn(id)?;
        ai::stop(turn.pid, turn.started_at);
        self.finish_turn(&t, &turn, Status::Stopped, json!(Problem::from(Reason::StoppedByPerson)))
    }

    fn last_turn(&self, task: &str) -> Res<Turn> {
        self.db().turns(task)?.pop().ok_or(Reason::TaskEmpty.into())
    }

    /// Nobody waits for the answer of what runs here: a failure is written down and shown.
    fn guard(&self, what: &str, f: impl FnOnce() -> Res<()>) {
        // One task that breaks leaves the others, and the watcher, as they were.
        let problem = match catch_unwind(AssertUnwindSafe(f)) {
            Ok(Ok(())) => return,
            Ok(Err(problem)) => problem,
            Err(panic) => {
                let text = panic.downcast_ref::<String>().map(String::as_str);
                let text = text.or(panic.downcast_ref::<&str>().copied());
                Reason::Unexpected.with(text.unwrap_or_default())
            }
        };
        if self.log.write(&format!("{what}: {:?}, {}", problem.reason, problem.detail)) {
            (self.notify)(Event::Trouble(problem));
        }
    }

    fn lock_step(&self) -> MutexGuard<'_, ()> {
        lock(&self.step)
    }

    /// Claude sessions opened outside Lacrax.
    pub fn external_sessions(&self) -> Res<Vec<claude::ExternalSession>> {
        let own: Vec<String> = self.db().tasks()?.into_iter().map(|t| t.session).collect();
        Ok(claude::external_sessions(&self.program(Ai::Claude)?)?
            .into_iter()
            .filter(|s| is_elsewhere(s, &own, &self.home))
            .collect())
    }
}

/// Whether an AI lets anything through, as its tasks found out.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Session {
    #[default]
    Open,
    Ended,
    /// The person went to sign in: an account with no plan has no other way to prove it.
    Opening,
}

/// Where the history keeps what an AI said. Claude, which was alone, has the plain names.
fn kept(ai: Ai, what: &'static str) -> &'static str {
    match (ai, what) {
        (Ai::Codex, "account") => "codex_account",
        (Ai::Codex, "session") => "codex_session",
        (Ai::Codex, _) => "codex_limits",
        (Ai::Claude, what) => what,
    }
}

/// Neither a task of Lacrax nor the Claude it asks for the account, which runs in its folder.
fn is_elsewhere(s: &claude::ExternalSession, own: &[String], home: &Path) -> bool {
    !own.contains(&s.session) && ai::relative_path(&home.to_string_lossy(), &s.folder) != "."
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::TestFolder;

    #[test]
    fn after_an_update_the_open_task_comes_back_only_once() {
        let home = TestFolder::new();
        let open = || Engine::new(home.to_path_buf(), "no-program".into(), |_| {}).unwrap();
        open().db().set_data("reopen", &"a-task").unwrap();
        let reopened = || open().load_state().unwrap().reopen;
        assert_eq!(reopened().as_deref(), Some("a-task"));
        assert_eq!(reopened(), None);
    }

    #[test]
    fn what_lacrax_opens_is_not_a_session_from_elsewhere() {
        let is_elsewhere = |session: &str, folder: &str| {
            let s = claude::ExternalSession {
                folder: folder.into(),
                status: "busy".into(),
                session: session.into(),
            };
            super::is_elsewhere(&s, &["mine".into()], Path::new("C:\\Users\\a\\.lacrax"))
        };
        assert!(is_elsewhere("other", "C:/repos/shop"));
        assert!(!is_elsewhere("mine", "C:/repos/shop"));
        assert!(!is_elsewhere("other", "c:/users/a/.lacrax/"));
    }

    #[test]
    fn the_news_are_only_those_of_the_version_that_runs() {
        let news = News { version: "0.2.0".into(), notes: "New".into() };
        assert_eq!(news.clone().of("0.2.0"), Some(news.clone()));
        assert_eq!(news.of("0.1.0"), None, "it was not installed in the end");
    }
}
