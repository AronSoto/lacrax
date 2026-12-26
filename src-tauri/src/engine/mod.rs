//! Creates tasks, watches their processes and decides their status. Knows nothing of the window.

use crate::{
    ai::{self, Ai, Run, permissions},
    common::{Log, Problem, Reason, Res, lock},
    db::{Agent, Attached, Db, Decision, Key, Project, SavedTask, Settings, Status, Task, Turn},
};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    panic::{AssertUnwindSafe, catch_unwind},
    path::PathBuf,
    sync::{
        Mutex, MutexGuard,
        atomic::{AtomicBool, Ordering},
    },
};

mod accounts;
mod agents;
mod attached;
mod chats;
mod conversation;
mod copies;
mod helper;
mod projects;
mod pulls;
mod said;
mod turns;
mod watch;

pub use crate::db::{Review, SpentLimit};
pub use accounts::AiAccount;
pub use agents::{AgentPage, FileEdit, Made, NewAgent, Stage, Suggestion, Talk};
pub use attached::{Looked, look_at};
use conversation::Readers;
pub use copies::Loss;
pub use projects::ProjectPage;
pub use pulls::{ProjectRepo, PullCheck, PullOffer};
pub use said::Said;

#[derive(Debug, Clone, PartialEq)]
pub enum Event {
    /// The task list or something in it changed.
    Tasks,
    /// There is something new in this conversation: of a task, or of an agent being built.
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
    pub decision: Option<Decision>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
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
    /// Files and folders of the person. Only their paths count.
    pub attached: Vec<Attached>,
    /// Only for a new task: one that goes on keeps its own.
    pub ai: Ai,
    /// The same: who does it, if it is not the AI as it comes.
    pub agent: String,
    pub model: String,
    pub effort: String,
    pub permissions: String,
}

impl Prompt {
    /// What the person wrote. With nothing in it, there is nothing to ask for.
    fn words(&self) -> Res<&str> {
        let text = self.text.trim();
        if text.is_empty() { Err(Reason::PromptEmpty.into()) } else { Ok(text) }
    }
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
    /// Two tasks with the same name never pick the same branch. Taken before the other two.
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
        let reopen = db.data(Key::Reopen);
        db.set_data(Key::Reopen, &())?;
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

    fn run(&self, turn: &str) -> Run {
        Run::of(&self.home, turn)
    }

    pub fn program(&self, ai: Ai) -> Res<PathBuf> {
        let settings = self.db().settings();
        ai.locate(match ai {
            Ai::Claude => &settings.claude,
            Ai::Codex => &settings.codex,
        })
    }

    pub fn load_state(&self) -> Res<AppState> {
        let mut tasks = self.db().tasks()?;
        for t in tasks.iter_mut().filter(|t| t.status == Status::Running) {
            t.doing = self.doing(&t.id);
        }
        let db = self.db();
        let (projects, mut saved) = (db.projects()?, db.saved_tasks()?);
        // What is of a project that the person took out waits, out of sight, for it to come back.
        let is_here = |id: &str| id.is_empty() || projects.iter().any(|p| p.id == id);
        tasks.retain(|t| is_here(&t.project));
        saved.retain(|s| is_here(&s.project));
        Ok(AppState {
            projects,
            tasks,
            agents: db.agents()?,
            saved,
            settings: db.settings(),
            allowed: db.allowed()?,
            accounts: Ai::ALL
                .map(|ai| AiAccount {
                    ai,
                    account: db.data(Key::Account(ai)),
                    limits: db.data(Key::Limits(ai)).unwrap_or_default(),
                })
                .into(),
            news: db.data::<News>(Key::News).and_then(|n| n.of(env!("CARGO_PKG_VERSION"))),
            reopen: self.reopen.clone(),
            version: env!("CARGO_PKG_VERSION"),
        })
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
        let asked = match &t.decision {
            Some(Decision::Permission(asked))
                if t.status == Status::Permission && asked.id == request =>
            {
                asked
            }
            _ => return Err(Reason::RequestGone.into()),
        };
        let turn = self.last_turn(id)?;
        permissions::answer(&self.run(&turn.id), request, allow, message)?;
        if let (true, true, Some(command)) = (allow, always, &asked.command) {
            self.db().allow(&t.project, command)?;
        }
        self.db().set_status(id, Status::Running, None)?;
        self.tasks_changed();
        self.settled(id);
        Ok(())
    }

    /// The person has it in front: what it ended with is no longer news.
    pub fn see(&self, id: &str) -> Res<()> {
        let is_new = self.db().see(id)?;
        if is_new {
            self.tasks_changed();
        }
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

    fn tasks_changed(&self) {
        (self.notify)(Event::Tasks);
    }

    fn conversation_changed(&self, id: &str) {
        (self.notify)(Event::Conversation(id.into()));
    }

    fn account_changed(&self) {
        (self.notify)(Event::Account);
    }

    fn settled(&self, task: &str) {
        (self.notify)(Event::Settled(task.into()));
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
        let stopped = Decision::Problem(Reason::StoppedByPerson.into());
        self.finish_turn(&t, &turn, Status::Stopped, stopped)
    }

    fn last_turn(&self, task: &str) -> Res<Turn> {
        self.db().last_turn(task)?.ok_or(Reason::TaskEmpty.into())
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
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::TestFolder;

    #[test]
    fn after_an_update_the_open_task_comes_back_only_once() {
        let home = TestFolder::new();
        let open = || Engine::new(home.to_path_buf(), "no-program".into(), |_| {}).unwrap();
        open().db().set_data(Key::Reopen, &"a-task").unwrap();
        let reopened = || open().load_state().unwrap().reopen;
        assert_eq!(reopened().as_deref(), Some("a-task"));
        assert_eq!(reopened(), None);
    }

    #[test]
    fn the_news_are_only_those_of_the_version_that_runs() {
        let news = News { version: "0.2.0".into(), notes: "New".into() };
        assert_eq!(news.clone().of("0.2.0"), Some(news.clone()));
        assert_eq!(news.of("0.1.0"), None, "it was not installed in the end");
    }
}
