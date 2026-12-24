//! The watcher: looks at the agents, rebuilds every status from disk and starts what waits.

use super::{Engine, Event, Notice, Review};
use crate::{
    claude::{self, Launch, Limit, permissions},
    common::{Problem, Reason, Res},
    db::{Status, Task, Turn},
    git::{self, Work},
};
use serde_json::{Value, json};
use std::{fs, path::Path};

impl Engine {
    /// One round of the watcher: rebuilds every status from disk, also after reopening.
    pub fn tick(&self) {
        let _step = self.lock_step();
        if self.is_leaving() {
            return;
        }
        self.guard("watching", || {
            let tasks = self.db().open_tasks()?;
            for t in tasks.iter().filter(|t| t.status != Status::Queued) {
                self.guard(&format!("task {}", t.id), || self.check(t));
            }
            Ok(())
        });
        self.dispatch_now();
    }

    pub(super) fn dispatch(&self) {
        let _step = self.lock_step();
        self.dispatch_now();
    }

    pub(super) fn check(&self, t: &Task) -> Res<()> {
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

    pub(super) fn finish_turn(
        &self,
        t: &Task,
        turn: &Turn,
        status: Status,
        decision: Value,
    ) -> Res<()> {
        let run = self.run(&turn.id);
        let _ = fs::write(run.join("done"), "");
        let tokens = self.with_reader(t, &turn.id, |l| {
            l.read(&run.join("events.jsonl"));
            l.tokens
        });
        self.db().close_turn(&turn.id, tokens)?;
        let base = self.move_base(t)?;
        self.count_changes(&Task { base, ..t.clone() })?;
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

    /// If its agent brought what others did, its own work is compared with that.
    fn move_base(&self, t: &Task) -> Res<String> {
        let Ok(project) = self.db().project(&t.project) else { return Ok(t.base.clone()) };
        let repo = Path::new(&project.path);
        let base = git::moved_base(repo, Path::new(&t.folder), &t.base, &t.started_from);
        if base != t.base {
            self.db().set_base(&t.id, &base)?;
        }
        Ok(base)
    }

    fn count_changes(&self, t: &Task) -> Res<()> {
        if let Ok(c) = Work::Copy(Path::new(&t.folder)).changes(&t.base) {
            self.db().set_counts(
                &t.id,
                c.len() as u32,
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
        // Before the new one: with the window in front, that one does not come out.
        (self.notify)(Event::Settled(t.id.clone()));
        let wanted = match status {
            Status::Permission | Status::Question => a.notify_decision,
            Status::Review => a.notify_done,
            Status::Stopped => a.notify_error,
            _ => false,
        };
        if wanted && !self.is_leaving() {
            let (task, title) = (t.id.clone(), t.title.clone());
            let project = self.db().project(&t.project).map(|p| p.name).unwrap_or_default();
            (self.notify)(Event::Notice(Notice { task, title, project, status, decision }));
        }
        Ok(())
    }

    /// Starts queued tasks while there is room. One that waits for the person takes none.
    pub(super) fn dispatch_now(&self) {
        if self.is_leaving() {
            return;
        }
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
}

fn claude_said(text: &str) -> Problem {
    Reason::ClaudeError.with(claude::truncate_text(text.trim(), 400))
}
