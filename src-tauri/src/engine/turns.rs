//! What the person asks for: a new task, one more message, or to go on.

use super::{Engine, Event, Prompt, Said};
use crate::{
    ai::{self, Ai},
    common::{Reason, Res, lock, now},
    db::{Decision, Project, SavedTask, Status, Task, Turn},
    git,
};
use std::{
    fs,
    path::{Path, PathBuf},
};
use uuid::Uuid;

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
        let turn = self.prepare_turn(p.ai, text, &p.images, &p.attached)?;
        let creating = lock(&self.creating);
        // Again: somebody may have just taken it out, and nobody would see what works in it.
        let proj = proj.map(|p| self.db().project(&p.id)).transpose()?;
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
            decision: None,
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
            is_seen: false,
            is_pinned: false,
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

    pub fn save_task(&self, project: &str, p: &Prompt) -> Res<()> {
        let text = p.text.trim();
        if text.is_empty() {
            return Err(Reason::PromptEmpty.into());
        }
        let name = ai::truncate_text(text.lines().next().unwrap_or(text).trim(), 60);
        let db = self.db();
        // Asked for again just as it was, it is the same one.
        let is_same = |s: &SavedTask| {
            s.instruction == text && s.project == project && s.ai == p.ai && s.agent == p.agent
        };
        if !db.saved_tasks()?.iter().any(is_same) {
            db.save_task(&SavedTask {
                id: Uuid::new_v4().to_string(),
                name,
                instruction: text.into(),
                project: db.project(project)?.id,
                ai: p.ai,
                agent: p.agent.clone(),
            })?;
        }
        drop(db);
        (self.notify)(Event::Tasks);
        Ok(())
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

    /// Written while the window showed it at work: it reads it then, or it goes on with it.
    pub fn send_at_work(&self, id: &str, p: Prompt) -> Res<()> {
        if self.say_midway(id, &p)? { Ok(()) } else { self.send_at(id, p, 0) }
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
        if !t.is_chat() {
            // Out of Lacrax, nobody would see it work.
            self.db().project(&t.project)?;
        }
        let last = self.last_turn(id)?;
        let unread = self.unread(&t)?;
        // Its agent never got to read what it was asked for: it all goes together.
        let before = unread.as_ref().map(|turn| Said {
            text: turn.instruction.clone(),
            images: self.images_of(turn),
            attached: self.attached_of(turn),
        });
        let now = Said { text: p.text, images: p.images, attached: p.attached };
        let all = before.into_iter().chain(self.left_unsaid(&last)).chain([now]);
        let Said { text, images, attached } = Said::join(all);
        if text.is_empty() {
            return Err(Reason::PromptEmpty.into());
        }
        // Before `step`: in a large project it takes a while, and the watcher goes on.
        self.restore_copy(&t)?;
        let _step = self.lock_step();
        let turn = self.prepare_turn(t.ai, &text, &images, &attached)?;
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
            db.set_status(id, Status::Queued, None)?;
            // Whatever it does now is not there yet.
            db.set_merged(id, "")?;
        }
        match &unread {
            Some(before) => drop(fs::remove_dir_all(self.run(&before.id).folder())),
            None => self.forget_unsaid(&last),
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
            l.read(&self.run(&last.id).events());
            l.went_unread()
        });
        Ok((!t.session_started || last.pid == 0 || failed).then_some(last))
    }

    /// The person signed in again: what could not get through goes on its way.
    pub(super) fn retry_signed_out(&self, ai: Ai) {
        self.guard("sending again after signing in", || {
            let tasks = self.db().tasks()?;
            let is_signed_out = |t: &Task| {
                matches!(&t.decision, Some(Decision::Problem(p)) if p.reason == ai.signed_out())
            };
            let waits =
                |t: &&Task| t.ai == ai && t.status == Status::Stopped && is_signed_out(t);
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
        let resets_at = match &t.decision {
            Some(Decision::Limit(spent)) => spent.limit.resets_at,
            _ => 0,
        };
        if t.status != Status::Limit || resets_at == 0 {
            return Err(Reason::RequestGone.into());
        }
        if p.text.trim().is_empty() && self.unread(&t)?.is_none() {
            p.text = otherwise.into();
        }
        self.send_at(id, p, resets_at + MARGIN)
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
