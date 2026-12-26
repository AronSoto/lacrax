//! The watcher: looks at the agents, rebuilds every status from disk and starts what waits.

use super::{Engine, Event, Notice, Review, SpentLimit, chats::rules_of};
use crate::{
    ai::{self, Launch, permissions},
    common::{Reason, Res, now},
    db::{Decision, Status, Task, Turn},
    git::{self, Work},
};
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
        self.guard("watching the agents", || self.check_builders());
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
        let live = ai::is_alive(turn.pid, turn.started_at);
        let (fresh, moved_on, model, session, initialized, limits, finish) =
            self.with_reader(t, &turn.id, |l| {
                let fresh = l.read(&run.events());
                let moved_on = fresh && l.moved_on();
                let (model, session) = (l.model.clone(), l.session.clone());
                let limits = l.new_limits();
                (fresh, moved_on, model, session, l.initialized, limits, l.finish.clone())
            });
        if fresh {
            (self.notify)(Event::Conversation(t.id.clone()));
        }
        if moved_on {
            (self.notify)(Event::Tasks);
        }
        if initialized && self.db().mark_session_started(t, &model, &session)? {
            (self.notify)(Event::Tasks);
        }
        // Not only when fresh: the window could have read them first, and each one comes once.
        if !limits.is_empty() {
            self.learn_limits(t.ai, limits)?;
        }
        if !live {
            if let Some(f) = &finish {
                self.learn_session(t.ai, f)?;
            }
            let (status, decision) = match finish {
                Some(f) if f.error => match (f.limit, f.reason) {
                    (Some(limit), _) => (
                        Status::Limit,
                        Decision::Limit(SpentLimit { limit: self.spent(t.ai, limit)? }),
                    ),
                    (_, Some(reason)) => (Status::Stopped, Decision::Problem(reason.with(&f.text))),
                    _ => (Status::Stopped, Decision::Problem(t.ai.said(&f.text))),
                },
                Some(f) if t.is_chat() => {
                    let summary = ai::truncate_text(&f.text, 600);
                    (Status::Idle, Decision::Review(Review { summary }))
                }
                Some(f) => match ai::split_question(&f.text) {
                    (_, Some(p)) => (Status::Question, Decision::Question(p)),
                    (text, None) => {
                        let summary = ai::truncate_text(&text, 600);
                        (Status::Review, Decision::Review(Review { summary }))
                    }
                },
                None => {
                    let err = fs::read_to_string(run.errors()).unwrap_or_default();
                    let problem = if initialized || err.trim().is_empty() {
                        Reason::ProcessClosed.into()
                    } else {
                        t.ai.said(&err)
                    };
                    (Status::Stopped, Decision::Problem(problem))
                }
            };
            // Whatever it left unread is next. If that cannot go, it is told as ended all the same.
            let is_done = matches!(status, Status::Review | Status::Idle);
            let went_on = if is_done { self.go_on(t, &turn) } else { Ok(false) };
            return match went_on {
                Ok(true) => Ok(()),
                _ => self.finish_turn(t, &turn, status, decision).and(went_on.map(drop)),
            };
        }
        match t.ai.pending(&run, Path::new(&t.folder)) {
            Some(s) => {
                let is_allowed = s.command.as_ref().is_some_and(|c| {
                    self.db()
                        .allowed()
                        .is_ok_and(|v| v.iter().any(|p| p.project == t.project && &p.command == c))
                });
                if is_allowed {
                    return permissions::answer(&run, &s.id, true, None);
                }
                let decision = Some(Decision::Permission(s));
                if t.decision != decision {
                    self.count_changes(t)?;
                }
                self.change_status(t, Status::Permission, decision)
            }
            None => self.change_status(t, Status::Running, None),
        }
    }

    /// Its figures and its changes, once its agent is gone.
    pub(super) fn end_turn(&self, t: &Task, turn: &Turn) -> Res<()> {
        let run = self.run(&turn.id);
        let _ = fs::write(run.done(), "");
        let tokens = self.with_reader(t, &turn.id, |l| {
            l.read(&run.events());
            l.tokens
        });
        self.db().close_turn(&turn.id, tokens)?;
        let base = self.move_base(t)?;
        self.count_changes(&Task { base, ..t.clone() })
    }

    pub(super) fn finish_turn(
        &self,
        t: &Task,
        turn: &Turn,
        status: Status,
        decision: Decision,
    ) -> Res<()> {
        self.end_turn(t, turn)?;
        self.change_status(t, status, Some(decision))?;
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
        // Of a chat, git would look at whatever repository its folder is in.
        if t.is_chat() {
            return Ok(());
        }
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

    fn change_status(&self, t: &Task, status: Status, decision: Option<Decision>) -> Res<()> {
        let (change, a) = {
            let db = self.db();
            (db.set_status(&t.id, status, decision.as_ref())?, db.settings())
        };
        if !change {
            return Ok(());
        }
        (self.notify)(Event::Tasks);
        // Before the new one: with the window in front, that one does not come out.
        (self.notify)(Event::Settled(t.id.clone()));
        let wanted = match status {
            Status::Permission | Status::Question | Status::Limit => a.notify_decision,
            Status::Review | Status::Idle => a.notify_done,
            Status::Stopped => a.notify_error,
            _ => false,
        };
        if wanted && !self.is_leaving() {
            let (task, title) = (t.id.clone(), t.title.clone());
            let project = self.db().project(&t.project).map(|p| p.name).unwrap_or_default();
            (self.notify)(Event::Notice(Notice {
                task,
                title,
                project,
                ai: t.ai,
                status,
                decision,
            }));
        }
        Ok(())
    }

    /// Starts what is queued. Only one that waits for its plan stays there, until its hour.
    pub(super) fn dispatch_now(&self) {
        if self.is_leaving() {
            return;
        }
        self.guard("starting tasks", || {
            let tasks = self.db().open_tasks()?;
            let is_time = |t: &&Task| t.status == Status::Queued && t.starts_at <= now();
            for t in tasks.iter().filter(is_time) {
                if let Err(e) = self.start(t) {
                    self.change_status(t, Status::Stopped, Some(Decision::Problem(e)))?;
                }
            }
            Ok(())
        });
    }

    fn start(&self, t: &Task) -> Res<()> {
        let turn = self.last_turn(&t.id)?;
        self.db().set_status(&t.id, Status::Running, None)?;
        let crew = self.crew_of(t)?;
        let (rules, plugin) = match &crew {
            Some((rules, folder)) => (rules.as_str(), Some(folder.as_path())),
            None => (rules_of(t), None),
        };
        let reads = self.given_to(&t.id)?;
        let seconds = self.db().settings().permission_hours.clamp(1, 168) * 3600;
        let (pid, started_at) = t.ai.launch(
            &self.program(t.ai)?,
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
                rules,
                plugin,
                reads: &reads,
                only_answers: false,
            },
        )?;
        let saved = self.db().set_process(&turn.id, pid, started_at);
        if saved.is_err() {
            // Nobody could watch it nor stop it later.
            ai::stop(pid, started_at);
        }
        saved?;
        (self.notify)(Event::Tasks);
        Ok(())
    }
}
