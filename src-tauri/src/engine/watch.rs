//! The watcher: looks at the agents, rebuilds every status from disk and starts what waits.

use super::{Engine, Event, Notice, Review, SpentLimit, chats::rules_of};
use crate::{
    ai::{self, Ai, Finish, Launch, Limit, Run, permissions},
    common::{Reason, Res, now},
    db::{Decision, Status, Task, Turn},
    git::{self, Work},
};
use std::{fs, path::Path};

/// What the agent of a task wrote since the last round, and how far it has come.
struct Heard {
    is_new: bool,
    /// It began another action.
    moved_on: bool,
    limits: Vec<Limit>,
    initialized: bool,
    model: String,
    session: String,
    finish: Option<Finish>,
}

/// What the AI of a turn said to end it or, if it did not get there, why.
pub(super) fn ending(ai: Ai, run: &Run, finish: Option<&Finish>, initialized: bool) -> Res<String> {
    let Some(f) = finish else {
        let err = fs::read_to_string(run.errors()).unwrap_or_default();
        // Once it began, what is written there is not why it ended.
        let is_why = !initialized && !err.trim().is_empty();
        return Err(if is_why { ai.said(&err) } else { Reason::ProcessClosed.into() });
    };
    match f.reason {
        _ if !f.error => Ok(f.text.clone()),
        Some(reason) => Err(reason.with(&f.text)),
        None => Err(ai.said(&f.text)),
    }
}

fn review(text: &str) -> Decision {
    Decision::Review(Review { summary: ai::truncate_text(text, 600) })
}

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

    /// What its agent wrote since the last round, and what becomes of the task with it.
    pub(super) fn check(&self, t: &Task) -> Res<()> {
        let turn = self.last_turn(&t.id)?;
        let run = self.run(&turn.id);
        // Checked before reading: otherwise an ending written in between is lost.
        let live = ai::is_alive(turn.pid, turn.started_at);
        let heard = self.with_reader(t, &turn.id, |l| {
            let is_new = l.read(&run.events());
            Heard {
                is_new,
                moved_on: is_new && l.moved_on(),
                limits: l.new_limits(),
                initialized: l.initialized,
                model: l.model.clone(),
                session: l.session.clone(),
                finish: l.finish.clone(),
            }
        });
        if heard.is_new {
            self.conversation_changed(&t.id);
        }
        if heard.moved_on {
            self.tasks_changed();
        }
        if heard.initialized && self.db().mark_session_started(t, &heard.model, &heard.session)? {
            self.tasks_changed();
        }
        // Not only when new: the window could have read them first, and each one comes once.
        self.learn_limits(t.ai, heard.limits)?;
        if live {
            self.check_permission(t, &run)
        } else {
            self.conclude(t, &turn, heard.finish.as_ref(), heard.initialized)
        }
    }

    /// It is at work, unless it waits for a permission that the person did not give for good.
    fn check_permission(&self, t: &Task, run: &Run) -> Res<()> {
        let Some(asked) = t.ai.pending(run, Path::new(&t.folder)) else {
            return self.change_status(t, Status::Running, None);
        };
        let is_allowed = asked.command.as_ref().is_some_and(|c| {
            self.db()
                .allowed()
                .is_ok_and(|v| v.iter().any(|p| p.project == t.project && &p.command == c))
        });
        if is_allowed {
            return permissions::answer(run, &asked.id, true, None);
        }
        let decision = Some(Decision::Permission(asked));
        if t.decision != decision {
            self.count_changes(t)?;
        }
        self.change_status(t, Status::Permission, decision)
    }

    /// Its agent is gone: it goes on with what is left to read, or it ends for the person.
    fn conclude(
        &self,
        t: &Task,
        turn: &Turn,
        finish: Option<&Finish>,
        initialized: bool,
    ) -> Res<()> {
        if let Some(f) = finish {
            self.learn_session(t.ai, f)?;
        }
        let ended = ending(t.ai, &self.run(&turn.id), finish, initialized);
        let (status, decision) = match (finish, ended) {
            (Some(Finish { error: true, limit: Some(limit), .. }), _) => {
                let limit = self.spent(t.ai, limit.clone())?;
                (Status::Limit, Decision::Limit(SpentLimit { limit }))
            }
            (_, Err(problem)) => (Status::Stopped, Decision::Problem(problem)),
            (_, Ok(text)) if t.is_chat() => (Status::Idle, review(&text)),
            (_, Ok(text)) => match ai::split_question(&text) {
                (_, Some(question)) => (Status::Question, Decision::Question(question)),
                (text, None) => (Status::Review, review(&text)),
            },
        };
        // Whatever it left unread is next. If that cannot go, it is told as ended all the same.
        let is_done = matches!(status, Status::Review | Status::Idle);
        let went_on = if is_done { self.go_on(t, turn) } else { Ok(false) };
        match went_on {
            Ok(true) => Ok(()),
            _ => self.finish_turn(t, turn, status, decision).and(went_on.map(drop)),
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
        self.conversation_changed(&t.id);
        self.tasks_changed();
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
        self.tasks_changed();
        // Before the new one: with the window in front, that one does not come out.
        self.settled(&t.id);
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
        self.tasks_changed();
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::TestFolder;

    #[test]
    fn why_a_turn_ended_is_told_by_whoever_knows_it() {
        let folder = TestFolder::new();
        let run = Run::new(&*folder);
        let finish =
            |error, reason| Finish { error, text: "Its words".into(), limit: None, reason };
        let end = |f: Option<Finish>, initialized| {
            ending(Ai::Codex, &run, f.as_ref(), initialized).map_err(|p| (p.reason, p.detail))
        };
        assert_eq!(end(Some(finish(false, None)), true), Ok("Its words".into()));
        let own = |reason, detail: &str| Err((reason, detail.to_owned()));
        let failed = end(Some(finish(true, None)), true);
        assert_eq!(failed, own(Reason::CodexError, "Its words"));
        let known = end(Some(finish(true, Some(Reason::CodexSignedOut))), true);
        assert_eq!(known, own(Reason::CodexSignedOut, "Its words"));
        // It said nothing at the end: only one that never began left there why.
        let closed = own(Reason::ProcessClosed, "");
        assert_eq!(end(None, false), closed);
        fs::write(run.errors(), " \n").unwrap();
        assert_eq!(end(None, false), closed);
        fs::write(run.errors(), "Invalid API key\n").unwrap();
        assert_eq!(end(None, false), own(Reason::CodexError, "Invalid API key"));
        assert_eq!(end(None, true), closed);
    }
}
