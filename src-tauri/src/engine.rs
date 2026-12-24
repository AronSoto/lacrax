//! Creates tasks, watches their processes and decides their status. Knows nothing of the window.

use crate::{
    Res,
    claude::{self, Account, Doing, EventReader, Launch, Limit, Message, MessageKind},
    db::{Db, Project, Settings, Status, Task, Turn},
    git::{self, Work},
    log::Log,
    now, permissions,
    problem::{Problem, Reason},
    update::News,
};
use base64::{Engine as _, prelude::BASE64_STANDARD};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    fs,
    panic::{AssertUnwindSafe, catch_unwind},
    path::{Path, PathBuf},
    sync::{Mutex, MutexGuard},
};
use uuid::Uuid;

mod copies;

#[derive(Debug, Clone, PartialEq)]
pub enum Event {
    /// The task list or something in it changed.
    Tasks,
    /// There is something new in this task's conversation.
    Conversation(String),
    /// Whose Claude it is, or what is left of its plan.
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
    pub status: Status,
    #[cfg_attr(test, ts(type = "Decision | null"))]
    pub decision: Value,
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
    pub model: String,
    pub effort: String,
    pub permissions: String,
}

#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct AppState {
    pub projects: Vec<Project>,
    pub tasks: Vec<Task>,
    pub settings: Settings,
    pub allowed: Vec<crate::db::AllowedCommand>,
    /// As Claude last said it.
    pub account: Option<Account>,
    pub limits: Vec<Limit>,
    /// What this version brings, until the person has seen it.
    pub news: Option<News>,
    /// The task that was open when an update closed the window.
    pub reopen: Option<String>,
    pub version: &'static str,
}

/// What each agent has said so far, by task and by turn.
#[derive(Default)]
struct Readers {
    /// The task on the window. The others are forgotten when they end.
    shown: String,
    tasks: HashMap<String, HashMap<String, EventReader>>,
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
        let in_use = helpers_in_use(&home, &db);
        let program = permission_helper(&home, &program, in_use.as_deref()).unwrap_or(program);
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
            notify: Box::new(notify),
        })
    }

    pub fn db(&self) -> MutexGuard<'_, Db> {
        self.db.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn run(&self, turn: &str) -> PathBuf {
        self.home.join("runs").join(turn)
    }

    pub fn claude(&self) -> Res<PathBuf> {
        let chosen = self.db().settings().claude;
        claude::locate(&chosen)
    }

    /// Asks Claude for the account, its models and what is left of the plan.
    pub fn refresh_account(&self) -> Res<()> {
        let (account, limits) = claude::account(&self.claude()?, &self.home)?;
        {
            let db = self.db();
            db.set_data("account", &account)?;
            db.set_data("limits", &limits)?;
        }
        (self.notify)(Event::Account);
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
            settings: db.settings(),
            allowed: db.allowed()?,
            account: db.data("account"),
            limits: db.data("limits").unwrap_or_default(),
            news: db.data::<News>("news").and_then(|n| n.of(env!("CARGO_PKG_VERSION"))),
            reopen: self.reopen.clone(),
            version: env!("CARGO_PKG_VERSION"),
        })
    }

    fn doing(&self, task: &str) -> Option<Doing> {
        let turn = self.last_turn(task).ok()?;
        self.readers().tasks.get(task)?.get(&turn.id)?.doing()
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

    pub fn create(&self, project: &str, p: Prompt) -> Res<Task> {
        let text = p.text.trim();
        if text.is_empty() {
            return Err(Reason::PromptEmpty.into());
        }
        let proj = self
            .db()
            .projects()?
            .into_iter()
            .find(|x| x.id == project)
            .ok_or(Reason::ProjectMissing)?;
        let repo = Path::new(&proj.path);
        let turn = self.prepare_turn(text, &p.images)?;
        let copies = self.home.join("worktrees").join(&proj.id[..8]);
        let creating = self.creating.lock().unwrap_or_else(|e| e.into_inner());
        let title = claude::truncate_text(text.lines().next().unwrap_or(text).trim(), 90);
        let (id, short) = (Uuid::new_v4().to_string(), slug(&title));
        // A closed task keeps its place, also when the person has merged and deleted its branch.
        let taken: Vec<String> = self.db().tasks()?.into_iter().map(|t| t.folder).collect();
        let is_free = |n: &String| {
            !git::branch_exists(repo, &format!("lacrax/{n}"))
                && !taken.iter().any(|t| Path::new(t) == copies.join(n))
        };
        let name = (1..)
            .map(|n| if n == 1 { short.clone() } else { format!("{short}-{n}") })
            .find(is_free)
            .unwrap_or_default();
        let branch = format!("lacrax/{name}");
        let target = copies.join(&name);
        let base = git::create_worktree(repo, &target, &branch)?;
        let task = Task {
            id: id.clone(),
            project: proj.id,
            title,
            status: Status::Queued,
            decision: Value::Null,
            branch,
            folder: target.to_string_lossy().into_owned(),
            base,
            session: Uuid::new_v4().to_string(),
            session_started: false,
            model: p.model.clone(),
            actual_model: String::new(),
            effort: p.effort.clone(),
            permissions: valid_mode(&p.permissions)?.into(),
            tokens: 0,
            added: 0,
            removed: 0,
            created_at: now(),
            since: now(),
            doing: None,
        };
        {
            // Together: the watcher never sees a task without its instruction.
            let db = self.db();
            db.create_task(&task)?;
            db.create_turn(&id, &turn)?;
        }
        drop(creating);
        self.dispatch();
        (self.notify)(Event::Tasks);
        self.db().task(&id)
    }

    /// Continues a task that waits for the person or has already ended.
    pub fn send(&self, id: &str, p: Prompt) -> Res<()> {
        let _copies = self.lock_copies();
        let t = self.db().task(id)?;
        if t.status.is_open() {
            return Err(Reason::TaskBusy.into());
        }
        let text = p.text.trim();
        if text.is_empty() {
            return Err(Reason::PromptEmpty.into());
        }
        // Before `step`: in a large project it takes a while, and the watcher goes on.
        self.restore_copy(&t)?;
        let _step = self.lock_step();
        let turn = self.prepare_turn(text, &p.images)?;
        {
            let db = self.db();
            db.set_options(id, &p.model, &p.effort, valid_mode(&p.permissions)?)?;
            db.create_turn(id, &turn)?;
            db.set_status(id, Status::Queued, &Value::Null)?;
        }
        self.dispatch_now();
        (self.notify)(Event::Tasks);
        (self.notify)(Event::Settled(id.into()));
        (self.notify)(Event::Conversation(id.into()));
        Ok(())
    }

    /// `text` is what the agent reads to go on, in the person's language.
    pub fn resume(&self, id: &str, text: &str) -> Res<()> {
        let t = self.db().task(id)?;
        let text = if t.session_started {
            text.to_owned()
        } else {
            // It never got to start: the original instruction goes again.
            self.db().turns(id)?.first().map(|t| t.instruction.clone()).unwrap_or_default()
        };
        self.send(
            id,
            Prompt {
                text,
                model: t.model,
                effort: t.effort,
                permissions: t.permissions,
                ..Default::default()
            },
        )
    }

    /// Writes to disk what Claude will receive.
    fn prepare_turn(&self, text: &str, images: &[ImageAttachment]) -> Res<Turn> {
        let id = Uuid::new_v4().to_string();
        let run = self.run(&id);
        let failed = |e: std::io::Error| Reason::PromptNotSaved.with(e);
        fs::create_dir_all(&run).map_err(failed)?;
        let mut full = text.to_owned();
        if !images.is_empty() {
            let dir = run.join("attachments");
            fs::create_dir_all(&dir).map_err(failed)?;
            full.push_str("\n\nAttached images (open them to see them):");
            for (i, image) in images.iter().enumerate() {
                let ext = match image.mime.as_str() {
                    "image/png" => "png",
                    "image/jpeg" => "jpg",
                    "image/gif" => "gif",
                    "image/webp" => "webp",
                    _ => {
                        return Err(Reason::ImageType.into());
                    }
                };
                let path = dir.join(format!("{}.{ext}", i + 1));
                let data = BASE64_STANDARD.decode(&image.data).map_err(|_| Reason::ImageDamaged)?;
                fs::write(&path, data).map_err(failed)?;
                full.push_str(&format!("\n- {}", path.display()));
            }
        }
        fs::write(run.join("instruction.txt"), full).map_err(failed)?;
        Ok(Turn {
            id,
            instruction: text.into(),
            images: images.len() as u32,
            pid: 0,
            started_at: 0,
            closed: false,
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
        let t = self.db().task(id)?;
        if !t.status.is_open() {
            return Ok(());
        }
        let turn = self.last_turn(id)?;
        claude::stop(turn.pid, turn.started_at);
        self.finish_turn(&t, &turn, Status::Stopped, json!(Problem::from(Reason::StoppedByPerson)))
    }

    fn last_turn(&self, task: &str) -> Res<Turn> {
        self.db().turns(task)?.pop().ok_or(Reason::TaskEmpty.into())
    }

    pub fn conversation(&self, id: &str) -> Res<Vec<Message>> {
        let (t, turns) = {
            let db = self.db();
            (db.task(id)?, db.turns(id)?)
        };
        self.show(id);
        let mut v = Vec::new();
        for turn in turns {
            v.push(Message {
                kind: MessageKind::User,
                text: turn.instruction.clone(),
                images: turn.images,
                ..Default::default()
            });
            self.with_reader(&t, &turn.id, |l| {
                l.read(&self.run(&turn.id).join("events.jsonl"));
                v.extend(l.messages.iter().cloned().filter_map(|mut m| {
                    if m.kind == MessageKind::Text {
                        m.text = claude::split_question(&m.text).0;
                    }
                    m.live &= !turn.closed;
                    (m.kind != MessageKind::Text || !m.text.is_empty()).then_some(m)
                }));
                // What it managed to write stays, even if it is stopped halfway.
                if !l.partial.is_empty() {
                    let text = l.partial.split("QUESTION:").next().unwrap_or_default();
                    let text = text.trim_end_matches(['*', '`']).to_owned();
                    v.push(Message { text, live: !turn.closed, ..Default::default() });
                }
            });
        }
        Ok(v)
    }

    fn readers(&self) -> MutexGuard<'_, Readers> {
        self.readers.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn with_reader<T>(&self, t: &Task, turn: &str, f: impl FnOnce(&mut EventReader) -> T) -> T {
        let mut r = self.readers();
        let turns = r.tasks.entry(t.id.clone()).or_default();
        f(turns.entry(turn.into()).or_insert_with(|| EventReader::new(&t.folder)))
    }

    /// The window moves to another task: the one it leaves is forgotten if it had ended.
    fn show(&self, id: &str) {
        let before = std::mem::replace(&mut self.readers().shown, id.into());
        if before != id && !self.db().task(&before).is_ok_and(|t| t.status.is_open()) {
            self.readers().tasks.remove(&before);
        }
    }

    /// One round of the watcher: rebuilds every status from disk, also after reopening.
    pub fn tick(&self) {
        let _step = self.lock_step();
        self.guard("watching", || {
            let tasks = self.db().open_tasks()?;
            for t in tasks.iter().filter(|t| t.status != Status::Queued) {
                self.guard(&format!("task {}", t.id), || self.check(t));
            }
            Ok(())
        });
        self.dispatch_now();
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
        self.step.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn dispatch(&self) {
        let _step = self.lock_step();
        self.dispatch_now();
    }

    fn check(&self, t: &Task) -> Res<()> {
        let turn = self.last_turn(&t.id)?;
        let run = self.run(&turn.id);
        // Checked before reading: otherwise an ending written in between is lost.
        let live = claude::is_alive(turn.pid, turn.started_at);
        let (fresh, moved_on, model, initialized, limits, finish) =
            self.with_reader(t, &turn.id, |l| {
                let fresh = l.read(&run.join("events.jsonl"));
                let moved_on = fresh && l.moved_on();
                (fresh, moved_on, l.model.clone(), l.initialized, l.new_limits(), l.finish.clone())
            });
        if fresh {
            (self.notify)(Event::Conversation(t.id.clone()));
        }
        if moved_on {
            (self.notify)(Event::Tasks);
        }
        if initialized && self.db().mark_session_started(&t.id, &model)? {
            (self.notify)(Event::Tasks);
        }
        if fresh && !limits.is_empty() {
            let db = self.db();
            let known: Vec<Limit> = db.data("limits").unwrap_or_default();
            let limits = claude::merge_limits(known.clone(), limits);
            if limits != known {
                db.set_data("limits", &limits)?;
                drop(db);
                (self.notify)(Event::Account);
            }
        }
        if !live {
            let (status, decision) = match finish {
                Some(f) if f.error => (Status::Stopped, json!(claude_said(&f.text))),
                Some(f) => match claude::split_question(&f.text) {
                    (_, Some(p)) => (Status::Question, json!(p)),
                    (text, None) => {
                        let summary = claude::truncate_text(&text, 600);
                        (Status::Review, json!(Review { summary }))
                    }
                },
                None => {
                    let err = fs::read_to_string(run.join("err.log")).unwrap_or_default();
                    let problem = if initialized || err.trim().is_empty() {
                        Reason::ProcessClosed.into()
                    } else {
                        claude_said(&err)
                    };
                    (Status::Stopped, json!(problem))
                }
            };
            return self.finish_turn(t, &turn, status, decision);
        }
        match permissions::pending(&run, Path::new(&t.folder)) {
            Some(s) => {
                let is_allowed = s.command.as_ref().is_some_and(|c| {
                    self.db()
                        .allowed()
                        .is_ok_and(|v| v.iter().any(|p| p.project == t.project && &p.command == c))
                });
                if is_allowed {
                    return permissions::answer(&run, &s.id, true, None);
                }
                let decision = json!(s);
                if t.decision != decision {
                    self.count_changes(t)?;
                }
                self.change_status(t, Status::Permission, decision)
            }
            None => self.change_status(t, Status::Running, Value::Null),
        }
    }

    fn finish_turn(&self, t: &Task, turn: &Turn, status: Status, decision: Value) -> Res<()> {
        let run = self.run(&turn.id);
        let _ = fs::write(run.join("done"), "");
        let tokens = self.with_reader(t, &turn.id, |l| {
            l.read(&run.join("events.jsonl"));
            l.tokens
        });
        self.db().close_turn(&turn.id, tokens)?;
        self.count_changes(t)?;
        self.change_status(t, status, decision)?;
        {
            let mut r = self.readers();
            if r.shown != t.id {
                r.tasks.remove(&t.id);
            }
        }
        (self.notify)(Event::Conversation(t.id.clone()));
        (self.notify)(Event::Tasks);
        Ok(())
    }

    fn count_changes(&self, t: &Task) -> Res<()> {
        if let Ok(c) = Work::Copy(Path::new(&t.folder)).changes(&t.base) {
            self.db().set_counts(
                &t.id,
                c.iter().map(|x| x.added).sum(),
                c.iter().map(|x| x.removed).sum(),
            )?;
        }
        Ok(())
    }

    fn change_status(&self, t: &Task, status: Status, decision: Value) -> Res<()> {
        let (change, a, projects) = {
            let db = self.db();
            (db.set_status(&t.id, status, &decision)?, db.settings(), db.projects()?)
        };
        if !change {
            return Ok(());
        }
        (self.notify)(Event::Tasks);
        // Before the new one: with the window in front, that one does not come out.
        (self.notify)(Event::Settled(t.id.clone()));
        let wanted = match status {
            Status::Permission | Status::Question => a.notify_decision,
            Status::Review => a.notify_done,
            Status::Stopped => a.notify_error,
            _ => false,
        };
        if wanted {
            let (task, title) = (t.id.clone(), t.title.clone());
            let project = projects
                .into_iter()
                .find(|p| p.id == t.project)
                .map(|p| p.name)
                .unwrap_or_default();
            (self.notify)(Event::Notice(Notice { task, title, project, status, decision }));
        }
        Ok(())
    }

    /// Starts queued tasks while there is room. One that waits for the person takes none.
    fn dispatch_now(&self) {
        self.guard("starting tasks", || {
            let (tasks, max_running) = {
                let db = self.db();
                (db.open_tasks()?, db.settings().max_running.max(1))
            };
            let running = tasks.iter().filter(|t| t.status == Status::Running).count();
            let queue = tasks.iter().filter(|t| t.status == Status::Queued);
            for t in queue.take(max_running.saturating_sub(running)) {
                if let Err(e) = self.start(t) {
                    self.change_status(t, Status::Stopped, json!(e))?;
                }
            }
            Ok(())
        });
    }

    fn start(&self, t: &Task) -> Res<()> {
        let turn = self.last_turn(&t.id)?;
        self.db().set_status(&t.id, Status::Running, &Value::Null)?;
        let seconds = self.db().settings().permission_hours.clamp(1, 168) * 3600;
        let (pid, started_at) = claude::launch(
            &self.claude()?,
            &self.program,
            &Launch {
                run: &self.run(&turn.id),
                folder: Path::new(&t.folder),
                session: &t.session,
                is_new: !t.session_started,
                model: &t.model,
                effort: &t.effort,
                permissions: &t.permissions,
                seconds,
            },
        )?;
        let saved = self.db().set_process(&turn.id, pid, started_at);
        if saved.is_err() {
            // Nobody could watch it nor stop it later.
            claude::stop(pid, started_at);
        }
        saved?;
        (self.notify)(Event::Tasks);
        Ok(())
    }

    /// Claude sessions opened outside Lacrax.
    pub fn external_sessions(&self) -> Res<Vec<claude::ExternalSession>> {
        let own: Vec<String> = self.db().tasks()?.into_iter().map(|t| t.session).collect();
        Ok(claude::external_sessions(&self.claude()?)?
            .into_iter()
            .filter(|s| is_elsewhere(s, &own, &self.home))
            .collect())
    }
}

/// The settings of the turns at work: they name the program that asks for their permissions.
fn helpers_in_use(home: &Path, db: &Db) -> Option<String> {
    let mut settings = String::new();
    for t in db.open_tasks().ok()?.iter().filter(|t| t.status != Status::Queued) {
        let turn = db.turns(&t.id).ok()?.pop()?;
        let file = home.join("runs").join(turn.id).join("settings.json");
        settings.push_str(&fs::read_to_string(file).ok()?);
    }
    Some(settings)
}

/// A copy answers permissions: an installed program that is open cannot be updated.
fn permission_helper(
    home: &Path,
    program: &Path,
    in_use: Option<&str>,
) -> std::io::Result<PathBuf> {
    let m = program.metadata()?;
    let stamp = m.modified()?.duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs());
    let dir = home.join("bin");
    let helper = dir.join(format!("permission-{stamp}-{}.exe", m.len()));
    if !helper.exists() {
        fs::create_dir_all(&dir)?;
        // An agent opens its own only to ask: closed does not mean that nobody needs it.
        if let Some(in_use) = in_use {
            for old in fs::read_dir(&dir)?.flatten() {
                if !in_use.contains(&*old.file_name().to_string_lossy()) {
                    let _ = fs::remove_file(old.path());
                }
            }
        }
        // Whole or not at all: one cut halfway would deny everything from then on.
        let copy = helper.with_extension("tmp");
        fs::copy(program, &copy)?;
        fs::rename(copy, &helper)?;
    }
    Ok(helper)
}

/// Neither a task of Lacrax nor the Claude it asks for the account, which runs in its folder.
fn is_elsewhere(s: &claude::ExternalSession, own: &[String], home: &Path) -> bool {
    !own.contains(&s.session) && claude::relative_path(&home.to_string_lossy(), &s.folder) != "."
}

fn valid_mode(p: &str) -> Res<&str> {
    match p {
        "" => Ok("default"),
        "default" | "acceptEdits" | "plan" => Ok(p),
        _ => Err(Reason::PermissionMode.into()),
    }
}

fn claude_said(text: &str) -> Problem {
    Reason::ClaudeError.with(claude::truncate_text(text.trim(), 400))
}

/// A short, safe name for the branch: "Añadir envío" becomes "anadir-envio".
fn slug(title: &str) -> String {
    let mut s = String::new();
    for c in title.to_lowercase().chars() {
        let c = match c {
            'á' | 'à' | 'ä' | 'â' | 'ã' => 'a',
            'é' | 'è' | 'ë' | 'ê' => 'e',
            'í' | 'ì' | 'ï' | 'î' => 'i',
            'ó' | 'ò' | 'ö' | 'ô' | 'õ' => 'o',
            'ú' | 'ù' | 'ü' | 'û' => 'u',
            'ñ' => 'n',
            'ç' => 'c',
            c => c,
        };
        if c.is_ascii_alphanumeric() {
            s.push(c);
        } else if !s.is_empty() && !s.ends_with('-') {
            s.push('-');
        }
        if s.len() >= 40 {
            // Cut at the last whole word.
            s.truncate(s.rfind('-').unwrap_or(s.len()));
            break;
        }
    }
    let s = s.trim_matches('-');
    if s.is_empty() { "task".into() } else { s.into() }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Home(PathBuf);

    impl Home {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("lacrax-engine-{}", Uuid::new_v4()));
            fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
    }

    impl Drop for Home {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn only_the_helpers_that_nobody_needs_are_deleted() {
        let home = Home::new();
        let (program, bin) = (home.0.join("new.exe"), home.0.join("bin"));
        fs::create_dir_all(&bin).unwrap();
        fs::write(&program, "the new one").unwrap();
        let names = || {
            let all = fs::read_dir(&bin).unwrap();
            let mut v: Vec<_> =
                all.map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
            v.sort();
            v
        };
        for old in ["permission-1-1.exe", "permission-2-2.exe"] {
            fs::write(bin.join(old), "old").unwrap();
        }
        // Without knowing who uses them, all stay.
        let helper = permission_helper(&home.0, &program, None).unwrap();
        assert_eq!(fs::read_to_string(&helper).unwrap(), "the new one");
        assert_eq!(names().len(), 3);

        fs::remove_file(&helper).unwrap();
        let settings = r#"{"command": "\"C:/home/bin/permission-2-2.exe\" permission"}"#;
        permission_helper(&home.0, &program, Some(settings)).unwrap();
        assert!(helper.exists() && bin.join("permission-2-2.exe").exists());
        assert_eq!(names().len(), 2);
    }

    #[test]
    fn what_an_ended_task_said_is_kept_only_while_it_is_on_the_window() {
        let home = Home::new();
        let engine = Engine::new(home.0.clone(), "no-program".into(), |_| {}).unwrap();
        let project = Project { id: "p".into(), name: "p".into(), path: "p".into() };
        engine.db().add_project(&project).unwrap();
        for id in ["a", "b", "c"] {
            let task = Task {
                id: id.into(),
                project: "p".into(),
                title: id.into(),
                status: Status::Queued,
                decision: Value::Null,
                branch: String::new(),
                folder: home.0.join("nowhere").to_string_lossy().into_owned(),
                base: String::new(),
                session: String::new(),
                session_started: false,
                model: String::new(),
                actual_model: String::new(),
                effort: String::new(),
                permissions: String::new(),
                tokens: 0,
                added: 0,
                removed: 0,
                created_at: 0,
                since: 0,
                doing: None,
            };
            let turn = Turn {
                id: format!("turn-{id}"),
                instruction: "do it".into(),
                images: 0,
                pid: 0,
                started_at: 0,
                closed: false,
            };
            fs::create_dir_all(engine.run(&turn.id)).unwrap();
            let db = engine.db();
            db.create_task(&task).unwrap();
            db.create_turn(id, &turn).unwrap();
            db.set_status(id, Status::Running, &Value::Null).unwrap();
        }
        let kept = || {
            let mut v: Vec<_> = engine.readers().tasks.keys().cloned().collect();
            v.sort();
            v
        };
        for id in ["a", "b", "c"] {
            engine.conversation(id).unwrap();
        }
        assert_eq!(kept(), ["a", "b", "c"], "their agents go on");
        engine.stop("a").unwrap();
        engine.stop("c").unwrap();
        assert_eq!(kept(), ["b", "c"], "a ended and nobody looks at it");
        engine.conversation("a").unwrap();
        assert_eq!(kept(), ["a", "b"], "c had ended, and the window left it");
    }

    #[test]
    fn after_an_update_the_open_task_comes_back_only_once() {
        let home = Home::new();
        let open = || Engine::new(home.0.clone(), "no-program".into(), |_| {}).unwrap();
        open().db().set_data("reopen", &"a-task").unwrap();
        let reopened = || open().load_state().unwrap().reopen;
        assert_eq!(reopened().as_deref(), Some("a-task"));
        assert_eq!(reopened(), None);
    }

    #[test]
    fn slugs() {
        assert_eq!(super::slug("Añadir envío: ¿ya?"), "anadir-envio-ya");
        assert_eq!(super::slug("¿¿??"), "task");
        assert_eq!(super::slug("../../etc && rm"), "etc-rm");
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
    fn never_without_permissions() {
        assert!(super::valid_mode("bypassPermissions").is_err());
    }
}
