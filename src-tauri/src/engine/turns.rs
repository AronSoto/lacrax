//! What the person asks for: a new task, one more message, or to go on.

use super::{Engine, Event, ImageAttachment, Prompt};
use crate::{
    ai::{self, Ai},
    common::{Reason, Res, lock, now},
    db::{Project, Status, Task, Turn},
    git,
};
use base64::{Engine as _, prelude::BASE64_STANDARD};
use serde_json::{Value, json};
use std::{
    fs,
    path::{Path, PathBuf},
};
use uuid::Uuid;

/// What an AI can look at, and how each kind is kept.
const IMAGES: [(&str, &str); 4] =
    [("image/png", "png"), ("image/jpeg", "jpg"), ("image/gif", "gif"), ("image/webp", "webp")];

/// A window is not back at the very second: asking too early would only end the same way.
const MARGIN: i64 = 60_000;

/// Where a new task works.
#[derive(Default)]
struct Place {
    branch: String,
    folder: PathBuf,
    base: String,
    started_from: String,
}

impl Engine {
    pub fn create(&self, project: &str, p: Prompt) -> Res<Task> {
        let text = p.text.trim();
        if text.is_empty() {
            return Err(Reason::PromptEmpty.into());
        }
        // Without one it is a chat.
        let proj = if project.is_empty() { None } else { Some(self.db().project(project)?) };
        // First of all: one that cannot do it leaves nothing half made.
        let plugin = self.plugin_for(&p)?;
        let turn = self.prepare_turn(p.ai, text, &p.images)?;
        let creating = lock(&self.creating);
        let title = ai::truncate_text(text.lines().next().unwrap_or(text).trim(), 90);
        let id = Uuid::new_v4().to_string();
        let place = match &proj {
            Some(proj) => self.new_copy(proj, &title)?,
            None => self.new_room(&id)?,
        };
        let task = Task {
            id: id.clone(),
            project: proj.map(|p| p.id).unwrap_or_default(),
            title,
            is_named: false,
            status: Status::Queued,
            decision: Value::Null,
            branch: place.branch,
            folder: place.folder.to_string_lossy().into_owned(),
            base: place.base,
            session: Uuid::new_v4().to_string(),
            session_started: false,
            ai: p.ai,
            agent: p.agent.clone(),
            model: p.model.clone(),
            actual_model: String::new(),
            effort: p.effort.clone(),
            permissions: valid_mode(&p.permissions)?.into(),
            tokens: 0,
            files: 0,
            added: 0,
            removed: 0,
            created_at: now(),
            since: now(),
            starts_at: 0,
            started_from: place.started_from,
            merged_into: String::new(),
            discarded: false,
            pull_request: String::new(),
            uploaded: String::new(),
            doing: None,
        };
        {
            // Together: the watcher never sees a task without its instruction.
            let db = self.db();
            db.create_task(&task)?;
            db.set_plugin(&id, &plugin)?;
            db.create_turn(&id, &turn)?;
        }
        drop(creating);
        self.dispatch();
        (self.notify)(Event::Tasks);
        self.db().task(&id)
    }

    /// The copy of a new task, and the branch that is only its own.
    fn new_copy(&self, proj: &Project, title: &str) -> Res<Place> {
        let repo = Path::new(&proj.path);
        let copies = self.home.join("worktrees").join(&proj.id[..8]);
        let short = slug(title);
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
        let folder = copies.join(&name);
        let base = git::create_worktree(repo, &folder, &branch)?;
        let started_from = git::current_branch(repo).unwrap_or_default();
        Ok(Place { branch, folder, base, started_from })
    }

    fn new_room(&self, id: &str) -> Res<Place> {
        let folder = self.chat_folder(id);
        fs::create_dir_all(&folder).map_err(|e| Reason::TaskNotPrepared.with(e))?;
        Ok(Place { folder, ..Default::default() })
    }

    /// Continues a task that waits for the person or has already ended.
    pub fn send(&self, id: &str, p: Prompt) -> Res<()> {
        self.send_at(id, p, 0)
    }

    /// The same, but in the queue until that moment.
    fn send_at(&self, id: &str, p: Prompt, starts_at: i64) -> Res<()> {
        let _copies = self.lock_copies();
        let t = self.db().task(id)?;
        if t.status.is_open() {
            return Err(Reason::TaskBusy.into());
        }
        if t.discarded {
            return Err(Reason::WorkDiscarded.into());
        }
        let (mut text, mut images) = (p.text.trim().to_owned(), p.images);
        let unread = self.unread(&t)?;
        if let Some(before) = &unread {
            // Its agent never got to read what it was asked for: both go together.
            text = format!("{}\n\n{text}", before.instruction).trim().to_owned();
            images.splice(0..0, self.images_of(before));
        }
        if text.is_empty() {
            return Err(Reason::PromptEmpty.into());
        }
        // Before `step`: in a large project it takes a while, and the watcher goes on.
        self.restore_copy(&t)?;
        let _step = self.lock_step();
        let turn = self.prepare_turn(t.ai, &text, &images)?;
        {
            let db = self.db();
            db.set_options(id, &p.model, &p.effort, valid_mode(&p.permissions)?)?;
            match &unread {
                // Kept, the person and the agent would read it twice.
                Some(before) => {
                    db.replace_turn(id, &before.id, &turn, &Uuid::new_v4().to_string())?;
                }
                None => db.create_turn(id, &turn)?,
            }
            db.set_start(id, starts_at)?;
            db.set_status(id, Status::Queued, &Value::Null)?;
            // Whatever it does now is not there yet.
            db.set_merged(id, "")?;
        }
        if let Some(before) = &unread {
            let _ = fs::remove_dir_all(self.run(&before.id));
        }
        self.dispatch_now();
        (self.notify)(Event::Tasks);
        (self.notify)(Event::Settled(id.into()));
        (self.notify)(Event::Conversation(id.into()));
        Ok(())
    }

    /// If the person wrote nothing the agent reads `otherwise`, which comes in their language.
    pub fn resume(&self, id: &str, mut p: Prompt, otherwise: &str) -> Res<()> {
        let t = self.db().task(id)?;
        if p.text.trim().is_empty() && self.unread(&t)?.is_none() {
            p.text = otherwise.into();
        }
        self.send(id, p)
    }

    /// The last message, if nobody read it: its agent never opened, or failed before anything else.
    fn unread(&self, t: &Task) -> Res<Option<Turn>> {
        let last = self.last_turn(&t.id)?;
        let failed = self.with_reader(t, &last.id, |l| {
            l.read(&self.run(&last.id).join("events.jsonl"));
            l.went_unread()
        });
        Ok((!t.session_started || last.pid == 0 || failed).then_some(last))
    }

    /// The person signed in again: what could not get through goes on its way.
    pub(super) fn retry_signed_out(&self, ai: Ai) {
        self.guard("sending again after signing in", || {
            let reason = json!(ai.signed_out());
            let tasks = self.db().tasks()?;
            let waits = |t: &&Task| {
                t.ai == ai && t.status == Status::Stopped && t.decision["reason"] == reason
            };
            for t in tasks.iter().filter(waits) {
                // One that cannot go does not keep the others waiting.
                self.guard("sending again after signing in", || {
                    // Halfway through its work, how to go on is up to the person.
                    if self.unread(t)?.is_none() {
                        return Ok(());
                    }
                    let same = Prompt {
                        model: t.model.clone(),
                        effort: t.effort.clone(),
                        permissions: t.permissions.clone(),
                        ..Default::default()
                    };
                    self.send(&t.id, same)
                });
            }
            Ok(())
        });
    }

    /// Goes on by itself when the window of the plan that ran out is back, at the time it says.
    pub fn wait_for_limit(&self, id: &str, mut p: Prompt, otherwise: &str) -> Res<()> {
        let t = self.db().task(id)?;
        let resets_at = t.decision["limit"]["resets_at"].as_i64().unwrap_or(0);
        if t.status != Status::Limit || resets_at == 0 {
            return Err(Reason::RequestGone.into());
        }
        if p.text.trim().is_empty() && self.unread(&t)?.is_none() {
            p.text = otherwise.into();
        }
        self.send_at(id, p, resets_at + MARGIN)
    }

    /// Those of a turn, as they were kept for its AI. One that is gone is not worth stopping for.
    fn images_of(&self, turn: &Turn) -> Vec<ImageAttachment> {
        let folder = self.run(&turn.id).join("attachments");
        let read = |n: u32| {
            IMAGES.iter().find_map(|(mime, ext)| {
                let data = fs::read(folder.join(format!("{n}.{ext}"))).ok()?;
                Some(ImageAttachment { mime: (*mime).into(), data: BASE64_STANDARD.encode(data) })
            })
        };
        (1..=turn.images).filter_map(read).collect()
    }

    /// Writes to disk what its AI will receive.
    fn prepare_turn(&self, ai: Ai, text: &str, images: &[ImageAttachment]) -> Res<Turn> {
        let id = Uuid::new_v4().to_string();
        let run = self.run(&id);
        let failed = |e: std::io::Error| Reason::PromptNotSaved.with(e);
        fs::create_dir_all(&run).map_err(failed)?;
        let mut full = text.to_owned();
        if !images.is_empty() {
            let dir = run.join("attachments");
            fs::create_dir_all(&dir).map_err(failed)?;
            // Codex gets them with the message, and Claude has to open them.
            let is_told = ai == Ai::Claude;
            if is_told {
                full.push_str("\n\nAttached images (open them to see them):");
            }
            for (i, image) in images.iter().enumerate() {
                let known = IMAGES.iter().find(|(mime, _)| *mime == image.mime);
                let (_, ext) = known.ok_or(Reason::ImageType)?;
                let path = dir.join(format!("{}.{ext}", i + 1));
                let data = BASE64_STANDARD.decode(&image.data).map_err(|_| Reason::ImageDamaged)?;
                fs::write(&path, data).map_err(failed)?;
                if is_told {
                    full.push_str(&format!("\n- {}", path.display()));
                }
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
}

pub(super) fn valid_mode(p: &str) -> Res<&str> {
    match p {
        "" => Ok("default"),
        "default" | "acceptEdits" | "plan" => Ok(p),
        _ => Err(Reason::PermissionMode.into()),
    }
}

/// A short, safe name for the branch: "Añadir envío" becomes "anadir-envio".
pub(super) fn slug(title: &str) -> String {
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
    fn never_without_permissions() {
        assert!(super::valid_mode("bypassPermissions").is_err());
    }
}
