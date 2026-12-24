//! What the person asks for: a new task, one more message, or to go on.

use super::{Engine, Event, ImageAttachment, Prompt};
use crate::{
    claude,
    common::{Reason, Res, lock, now},
    db::{Status, Task, Turn},
    git,
};
use base64::{Engine as _, prelude::BASE64_STANDARD};
use serde_json::Value;
use std::{fs, path::Path};
use uuid::Uuid;

/// What Claude can look at, and how each kind is kept.
const IMAGES: [(&str, &str); 4] =
    [("image/png", "png"), ("image/jpeg", "jpg"), ("image/gif", "gif"), ("image/webp", "webp")];

impl Engine {
    pub fn create(&self, project: &str, p: Prompt) -> Res<Task> {
        let text = p.text.trim();
        if text.is_empty() {
            return Err(Reason::PromptEmpty.into());
        }
        let proj = self.db().project(project)?;
        let repo = Path::new(&proj.path);
        let turn = self.prepare_turn(text, &p.images)?;
        let copies = self.home.join("worktrees").join(&proj.id[..8]);
        let creating = lock(&self.creating);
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
            files: 0,
            added: 0,
            removed: 0,
            created_at: now(),
            since: now(),
            started_from: git::current_branch(repo).unwrap_or_default(),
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
        if t.discarded {
            return Err(Reason::WorkDiscarded.into());
        }
        let (mut text, mut images) = (p.text.trim().to_owned(), p.images);
        if !t.session_started {
            // Its agent never got to read what it was asked for: both go together.
            let before = self.last_turn(id)?;
            text = format!("{}\n\n{text}", before.instruction).trim().to_owned();
            images.splice(0..0, self.images_of(&before));
        }
        if text.is_empty() {
            return Err(Reason::PromptEmpty.into());
        }
        // Before `step`: in a large project it takes a while, and the watcher goes on.
        self.restore_copy(&t)?;
        let _step = self.lock_step();
        let turn = self.prepare_turn(&text, &images)?;
        {
            let db = self.db();
            db.set_options(id, &p.model, &p.effort, valid_mode(&p.permissions)?)?;
            db.create_turn(id, &turn)?;
            db.set_status(id, Status::Queued, &Value::Null)?;
            // Whatever it does now is not there yet.
            db.set_merged(id, "")?;
        }
        self.dispatch_now();
        (self.notify)(Event::Tasks);
        (self.notify)(Event::Settled(id.into()));
        (self.notify)(Event::Conversation(id.into()));
        Ok(())
    }

    /// If the person wrote nothing the agent reads `otherwise`, which comes in their language.
    pub fn resume(&self, id: &str, mut p: Prompt, otherwise: &str) -> Res<()> {
        if p.text.trim().is_empty() && self.db().task(id)?.session_started {
            p.text = otherwise.into();
        }
        self.send(id, p)
    }

    /// Those of a turn, as they were kept for Claude. One that is gone is not worth stopping for.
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
                let known = IMAGES.iter().find(|(mime, _)| *mime == image.mime);
                let (_, ext) = known.ok_or(Reason::ImageType)?;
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
}

fn valid_mode(p: &str) -> Res<&str> {
    match p {
        "" => Ok("default"),
        "default" | "acceptEdits" | "plan" => Ok(p),
        _ => Err(Reason::PermissionMode.into()),
    }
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
    fn never_without_permissions() {
        assert!(super::valid_mode("bypassPermissions").is_err());
    }
}
