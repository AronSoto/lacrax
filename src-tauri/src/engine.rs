//! Creates tasks, watches their processes and decides their status. Knows nothing of the window.

use crate::{
    Res,
    claude::{self, EventReader, Launch, Message, Usage},
    db::{Db, Project, Settings, Status, Task, Turn},
    git, now, permissions,
};
use base64::{Engine as _, prelude::BASE64_STANDARD};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::{Mutex, MutexGuard},
};
use uuid::Uuid;

#[derive(Debug, Clone, PartialEq)]
pub enum Event {
    /// The task list or something in it changed.
    Tasks,
    /// There is something new in this task's conversation.
    Conversation(String),
    Usage,
    Notice {
        task: String,
        title: String,
        body: String,
    },
}

#[derive(Deserialize, Clone, Debug)]
pub struct ImageAttachment {
    pub mime: String,
    pub data: String,
}

#[derive(Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct Prompt {
    pub text: String,
    pub images: Vec<ImageAttachment>,
    pub model: String,
    pub effort: String,
    pub permissions: String,
}

#[derive(Serialize)]
pub struct AppState {
    pub projects: Vec<Project>,
    pub tasks: Vec<Task>,
    pub settings: Settings,
    pub allowed: Vec<crate::db::AllowedCommand>,
    pub usage: Option<Usage>,
    pub version: &'static str,
}

pub struct Engine {
    home: PathBuf,
    program: PathBuf,
    db: Mutex<Db>,
    readers: Mutex<HashMap<String, EventReader>>,
    /// Launching, stopping and watching never overlap: a task with no pid yet would look dead.
    step: Mutex<()>,
    /// Two tasks with the same name never pick the same branch.
    creating: Mutex<()>,
    notify: Box<dyn Fn(Event) + Send + Sync>,
}

impl Engine {
    pub fn new(
        home: PathBuf,
        program: PathBuf,
        notify: impl Fn(Event) + Send + Sync + 'static,
    ) -> Res<Self> {
        fs::create_dir_all(&home)
            .map_err(|e| format!("No se pudo crear {}: {e}", home.display()))?;
        let db = Mutex::new(Db::open(&home.join("lacrax.db"))?);
        let program = permission_helper(&home, &program).unwrap_or(program);
        Ok(Self {
            home,
            program,
            db,
            readers: Mutex::default(),
            step: Mutex::default(),
            creating: Mutex::default(),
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

    pub fn load_state(&self) -> Res<AppState> {
        let db = self.db();
        Ok(AppState {
            projects: db.projects()?,
            tasks: db.tasks()?,
            settings: db.settings(),
            allowed: db.allowed()?,
            usage: db.data("usage"),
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
        db.projects()?
            .into_iter()
            .find(|p| p.path == path)
            .ok_or_else(|| "No se pudo guardar el proyecto.".into())
    }

    pub fn create(&self, project: &str, p: Prompt) -> Res<Task> {
        let text = p.text.trim();
        if text.is_empty() {
            return Err("Escribe qué necesitas para crear la tarea.".into());
        }
        let proj = self
            .db()
            .projects()?
            .into_iter()
            .find(|x| x.id == project)
            .ok_or("Elige un proyecto.")?;
        let repo = Path::new(&proj.path);
        let turn = self.prepare_turn(text, &p.images)?;
        let creating = self.creating.lock().unwrap_or_else(|e| e.into_inner());
        let title = claude::truncate_text(text.lines().next().unwrap_or(text).trim(), 90);
        let (id, short) = (Uuid::new_v4().to_string(), slug(&title));
        let name = (1..)
            .map(|n| if n == 1 { short.clone() } else { format!("{short}-{n}") })
            .find(|n| !git::branch_exists(repo, &format!("lacrax/{n}")))
            .unwrap_or_default();
        let branch = format!("lacrax/{name}");
        let target = self.home.join("worktrees").join(&proj.id[..8]).join(&name);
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
        let t = self.db().task(id)?;
        if matches!(t.status, Status::Queued | Status::Running | Status::Permission) {
            return Err(
                "El agente sigue trabajando. Espera a que termine o detenlo para escribirle."
                    .into(),
            );
        }
        let text = p.text.trim();
        if text.is_empty() {
            return Err("Escribe un mensaje para continuar.".into());
        }
        let turn = self.prepare_turn(text, &p.images)?;
        {
            let db = self.db();
            db.set_options(id, &p.model, &p.effort, valid_mode(&p.permissions)?)?;
            db.create_turn(id, &turn)?;
            db.set_status(id, Status::Queued, &Value::Null)?;
        }
        self.dispatch();
        (self.notify)(Event::Tasks);
        (self.notify)(Event::Conversation(id.into()));
        Ok(())
    }

    pub fn resume(&self, id: &str) -> Res<()> {
        let t = self.db().task(id)?;
        let text = if t.session_started {
            "Continúa donde quedaste.".to_owned()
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
        let failed = |e: std::io::Error| format!("No se pudo guardar la instrucción: {e}");
        fs::create_dir_all(&run).map_err(failed)?;
        let mut full = text.to_owned();
        if !images.is_empty() {
            let dir = run.join("attachments");
            fs::create_dir_all(&dir).map_err(failed)?;
            full.push_str("\n\nImágenes adjuntas (ábrelas para verlas):");
            for (i, image) in images.iter().enumerate() {
                let ext = match image.mime.as_str() {
                    "image/png" => "png",
                    "image/jpeg" => "jpg",
                    "image/gif" => "gif",
                    "image/webp" => "webp",
                    _ => {
                        return Err("Solo se pueden adjuntar imágenes PNG, JPG, GIF o WebP.".into());
                    }
                };
                let path = dir.join(format!("{}.{ext}", i + 1));
                let data = BASE64_STANDARD
                    .decode(&image.data)
                    .map_err(|_| "Una de las imágenes está dañada.".to_string())?;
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
        let t = self.db().task(id)?;
        if t.status != Status::Permission || t.decision["id"] != request {
            return Err("Esa solicitud ya no está pendiente.".into());
        }
        let turn = self.last_turn(id)?;
        permissions::answer(&self.run(&turn.id), request, allow, message)?;
        if let (true, true, Some(c)) = (allow, always, t.decision["command"].as_str()) {
            self.db().allow(&t.project, c)?;
        }
        self.db().set_status(id, Status::Running, &Value::Null)?;
        (self.notify)(Event::Tasks);
        Ok(())
    }

    pub fn stop(&self, id: &str) -> Res<()> {
        let t = self.db().task(id)?;
        if !matches!(t.status, Status::Queued | Status::Running | Status::Permission) {
            return Ok(());
        }
        let _step = self.lock_step();
        let turn = self.last_turn(id)?;
        claude::stop(turn.pid, turn.started_at);
        self.finish_turn(
            &t,
            &turn,
            Status::Stopped,
            json!({"reason": "La detuviste. Lo avanzado está guardado."}),
        )
    }

    /// Closes a task that needs nothing else: done or cancelled.
    pub fn close(&self, id: &str, done: bool) -> Res<()> {
        let t = self.db().task(id)?;
        if matches!(t.status, Status::Queued | Status::Running | Status::Permission) {
            return Err("Detén la tarea antes de cerrarla.".into());
        }
        self.db().set_status(
            id,
            if done { Status::Done } else { Status::Cancelled },
            &Value::Null,
        )?;
        (self.notify)(Event::Tasks);
        Ok(())
    }

    fn last_turn(&self, task: &str) -> Res<Turn> {
        self.db().turns(task)?.pop().ok_or_else(|| "La tarea no tiene mensajes.".into())
    }

    pub fn conversation(&self, id: &str) -> Res<Vec<Message>> {
        let (t, turns) = {
            let db = self.db();
            (db.task(id)?, db.turns(id)?)
        };
        let mut v = Vec::new();
        for turn in turns {
            let attached = match turn.images {
                0 => String::new(),
                1 => "1 imagen adjunta".into(),
                n => format!("{n} imágenes adjuntas"),
            };
            v.push(Message {
                kind: "user",
                text: turn.instruction.clone(),
                result: attached,
                ..Default::default()
            });
            self.with_reader(&t, &turn.id, |l| {
                l.read(&self.run(&turn.id).join("events.jsonl"));
                v.extend(l.messages.iter().cloned().filter_map(|mut m| {
                    if m.kind == "text" {
                        m.text = claude::split_question(&m.text).0;
                    }
                    m.live &= !turn.closed;
                    (m.kind != "text" || !m.text.is_empty()).then_some(m)
                }));
                // What it managed to write stays, even if it is stopped halfway.
                if !l.partial.is_empty() {
                    let text = l.partial.split("QUESTION:").next().unwrap_or_default();
                    let text = text.trim_end_matches(['*', '`']).to_owned();
                    v.push(Message {
                        kind: "text",
                        text,
                        live: !turn.closed,
                        ..Default::default()
                    });
                }
            });
        }
        Ok(v)
    }

    fn with_reader<T>(&self, t: &Task, turn: &str, f: impl FnOnce(&mut EventReader) -> T) -> T {
        let mut l = self.readers.lock().unwrap_or_else(|e| e.into_inner());
        f(l.entry(turn.into()).or_insert_with(|| EventReader::new(&t.folder)))
    }

    /// One round of the watcher: rebuilds every status from disk, also after reopening.
    pub fn tick(&self) {
        let _step = self.lock_step();
        let tasks = self.db().tasks().unwrap_or_default();
        for t in tasks.iter().filter(|t| matches!(t.status, Status::Running | Status::Permission)) {
            if let Err(e) = self.check(t) {
                eprintln!("task {}: {e}", t.id);
            }
        }
        self.dispatch_now();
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
        let (fresh, model, initialized, usage, finish) = self.with_reader(t, &turn.id, |l| {
            let fresh = l.read(&run.join("events.jsonl"));
            (fresh, l.model.clone(), l.initialized, l.usage.clone(), l.finish.clone())
        });
        if fresh {
            (self.notify)(Event::Conversation(t.id.clone()));
        }
        if initialized && self.db().mark_session_started(&t.id, &model)? {
            (self.notify)(Event::Tasks);
        }
        if let Some(u) = usage.filter(|_| fresh) {
            let db = self.db();
            if db.data::<Usage>("usage").as_ref() != Some(&u) {
                db.set_data("usage", &u)?;
                drop(db);
                (self.notify)(Event::Usage);
            }
        }
        if !live {
            let (status, decision) = match finish {
                Some(f) if f.error => (Status::Stopped, json!({"reason": reason_text(&f.text)})),
                Some(f) => match claude::split_question(&f.text) {
                    (_, Some(p)) => (Status::Question, json!(p)),
                    (text, None) => {
                        (Status::Review, json!({"summary": claude::truncate_text(&text, 600)}))
                    }
                },
                None => {
                    let err = fs::read_to_string(run.join("err.log")).unwrap_or_default();
                    let m = if initialized || err.trim().is_empty() {
                        "El proceso se cerró a mitad del trabajo. Lo avanzado está guardado.".into()
                    } else {
                        reason_text(&err)
                    };
                    (Status::Stopped, json!({"reason": m}))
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
        (self.notify)(Event::Conversation(t.id.clone()));
        (self.notify)(Event::Tasks);
        Ok(())
    }

    fn count_changes(&self, t: &Task) -> Res<()> {
        if let Ok(c) = git::changes(Path::new(&t.folder), &t.base) {
            self.db().set_counts(
                &t.id,
                c.iter().map(|x| x.added).sum(),
                c.iter().map(|x| x.removed).sum(),
            )?;
        }
        Ok(())
    }

    fn change_status(&self, t: &Task, status: Status, decision: Value) -> Res<()> {
        let (change, a) = {
            let db = self.db();
            (db.set_status(&t.id, status, &decision)?, db.settings())
        };
        if !change {
            return Ok(());
        }
        (self.notify)(Event::Tasks);
        if let Some(body) = notice_text(status, &decision, &a) {
            (self.notify)(Event::Notice { task: t.id.clone(), title: t.title.clone(), body });
        }
        Ok(())
    }

    /// Starts queued tasks while there is room.
    fn dispatch_now(&self) {
        let (tasks, max_running) = {
            let db = self.db();
            (db.tasks().unwrap_or_default(), db.settings().max_running.max(1))
        };
        let active = tasks
            .iter()
            .filter(|t| matches!(t.status, Status::Running | Status::Permission))
            .count();
        let mut queue: Vec<_> = tasks.into_iter().filter(|t| t.status == Status::Queued).collect();
        queue.sort_by_key(|t| t.since);
        for t in queue.into_iter().take(max_running.saturating_sub(active)) {
            let r = self.start(&t);
            if let Err(e) = r {
                let _ = self.change_status(&t, Status::Stopped, json!({"reason": e}));
            }
        }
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
        self.db().set_process(&turn.id, pid, started_at)?;
        (self.notify)(Event::Tasks);
        Ok(())
    }

    /// Claude sessions opened outside Lacrax.
    pub fn external_sessions(&self) -> Res<Vec<claude::ExternalSession>> {
        let own: Vec<String> = self.db().tasks()?.into_iter().map(|t| t.session).collect();
        Ok(claude::external_sessions(&self.claude()?)?
            .into_iter()
            .filter(|x| !own.contains(&x.session))
            .collect())
    }
}

/// A copy answers permissions: an installed program that is open cannot be updated.
fn permission_helper(home: &Path, program: &Path) -> std::io::Result<PathBuf> {
    let m = program.metadata()?;
    let stamp = m.modified()?.duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs());
    let dir = home.join("bin");
    let helper = dir.join(format!("permission-{stamp}-{}.exe", m.len()));
    if !helper.exists() {
        fs::create_dir_all(&dir)?;
        // Older ones go if nobody uses them; Windows refuses to delete an open one.
        fs::read_dir(&dir)?.flatten().for_each(|e| drop(fs::remove_file(e.path())));
        fs::copy(program, &helper)?;
    }
    Ok(helper)
}

fn notice_text(status: Status, decision: &Value, a: &Settings) -> Option<String> {
    let field = |k: &str| claude::truncate_text(decision[k].as_str().unwrap_or_default(), 180);
    let (what, body) = match status {
        Status::Permission if a.notify_decision => {
            let is_edit = matches!(decision["tool"].as_str(), Some("Edit" | "Write"));
            (field("title"), field(if is_edit { "detail" } else { "code" }))
        }
        Status::Question if a.notify_decision => ("Tiene una pregunta".into(), field("question")),
        Status::Review if a.notify_done => ("Terminó y espera tu revisión".into(), String::new()),
        Status::Stopped if a.notify_error => ("Se detuvo".into(), field("reason")),
        _ => return None,
    };
    Some(if body.is_empty() { what } else { format!("{what}\n{body}") })
}

fn valid_mode(p: &str) -> Res<&str> {
    match p {
        "" => Ok("default"),
        "default" | "acceptEdits" | "plan" => Ok(p),
        _ => Err("Ese modo de permisos no está disponible en Lacrax.".into()),
    }
}

fn reason_text(text: &str) -> String {
    let t = claude::truncate_text(text.trim(), 400);
    if t.is_empty() { "Claude Code terminó con un error.".into() } else { t }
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
    #[test]
    fn slugs() {
        assert_eq!(super::slug("Añadir envío: ¿ya?"), "anadir-envio-ya");
        assert_eq!(super::slug("¿¿??"), "task");
        assert_eq!(super::slug("../../etc && rm"), "etc-rm");
    }

    #[test]
    fn a_notice_of_an_edit_names_the_file_and_not_its_code() {
        use super::*;
        let body = |tool: &str, code: &str, detail: &str| {
            let d = json!({"title": "Asks", "tool": tool, "code": code, "detail": detail});
            notice_text(Status::Permission, &d, &Settings::default()).unwrap()
        };
        assert_eq!(body("Edit", "- a\n+ b", "src/a.rs"), "Asks\nsrc/a.rs");
        assert_eq!(body("Write", "+ b", "src/b.rs"), "Asks\nsrc/b.rs");
        assert_eq!(body("Bash", "npm test", "Run tests"), "Asks\nnpm test");
    }

    #[test]
    fn never_without_permissions() {
        assert!(super::valid_mode("bypassPermissions").is_err());
    }
}
