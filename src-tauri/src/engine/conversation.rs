//! What the window reads of a task: what was said in it, and what its agent is on.

use super::{Engine, said::Waiting};
use crate::{
    ai::{self, Doing, EventReader, Message, MessageKind, Run, said},
    common::{Res, lock},
    db::{Task, Turn},
};
use std::{collections::HashMap, sync::MutexGuard};

/// What each agent has said so far, by task and by turn.
#[derive(Default)]
pub(super) struct Readers {
    /// The task on the window. The others are forgotten when they end.
    pub(super) shown: String,
    pub(super) tasks: HashMap<String, HashMap<String, EventReader>>,
    /// Those that are building an agent, by turn.
    pub(super) builders: HashMap<String, super::agents::Builder>,
}

fn asked_in(turn: &Turn) -> Message {
    Message {
        kind: MessageKind::User,
        text: turn.instruction.clone(),
        images: turn.images,
        attached: turn.attached.clone(),
        ..Default::default()
    }
}

/// As the window has it. Its question goes apart, and there may be nothing else in it.
fn for_window(mut m: Message, is_over: bool) -> Option<Message> {
    if m.kind == MessageKind::Text {
        m.text = ai::split_question(&m.text).0;
        if m.text.is_empty() {
            return None;
        }
    }
    // Stopped, or never allowed: nobody can say that it was done.
    m.unfinished = m.live && is_over;
    m.live &= !is_over;
    Some(m)
}

/// What it managed to write stays, even if it is stopped halfway.
fn half_written(partial: &str, is_over: bool) -> Option<Message> {
    if partial.is_empty() {
        return None;
    }
    let text = partial.split("QUESTION:").next().unwrap_or_default();
    let text = text.trim_end_matches(['*', '`']).to_owned();
    Some(Message { text, live: !is_over, at: u64::MAX, ..Default::default() })
}

/// What the person wrote to it since then, and it has not read.
fn still_unread(run: &Run) -> impl Iterator<Item = Message> {
    said::waiting(run).into_iter().filter_map(|(id, one)| {
        let one: Waiting = serde_json::from_value(one).ok()?;
        Some(Message {
            kind: MessageKind::Said,
            text: one.text,
            images: one.images,
            attached: one.attached,
            waiting: Some(id),
            ..Default::default()
        })
    })
}

impl Engine {
    pub(super) fn doing(&self, task: &str) -> Option<Doing> {
        let turn = self.last_turn(task).ok()?;
        self.readers().tasks.get(task)?.get(&turn.id)?.doing()
    }

    pub fn conversation(&self, id: &str) -> Res<Vec<Message>> {
        let (t, turns) = {
            let db = self.db();
            (db.task(id)?, db.turns(id)?)
        };
        self.show(id);
        let mut all = Vec::new();
        for turn in &turns {
            all.push(asked_in(turn));
            all.extend(self.said_in(&t, turn));
        }
        if let Some(last) = turns.last() {
            all.extend(still_unread(&self.run(&last.id)));
        }
        Ok(all)
    }

    /// All that was said in a turn, after what the person asked for.
    fn said_in(&self, t: &Task, turn: &Turn) -> Vec<Message> {
        let run = self.run(&turn.id);
        let mut all = self.with_reader(t, &turn.id, |l| {
            l.read(&run.events());
            l.mark_allowed(&run, turn.closed);
            let whole = l.messages.iter().cloned().filter_map(|m| for_window(m, turn.closed));
            whole.chain(half_written(&l.partial, turn.closed)).collect::<Vec<_>>()
        });
        for (at, text) in said::heard(&run) {
            let i = all.iter().position(|m| m.at >= at).unwrap_or(all.len());
            all.insert(i, Message { kind: MessageKind::Said, text, at, ..Default::default() });
        }
        all
    }

    pub(super) fn readers(&self) -> MutexGuard<'_, Readers> {
        lock(&self.readers)
    }

    pub(super) fn with_reader<T>(
        &self,
        t: &Task,
        turn: &str,
        f: impl FnOnce(&mut EventReader) -> T,
    ) -> T {
        let mut r = self.readers();
        let turns = r.tasks.entry(t.id.clone()).or_default();
        f(turns.entry(turn.into()).or_insert_with(|| EventReader::new(t.ai, &t.folder)))
    }

    /// The window moves to another task: the one it leaves is forgotten if it had ended.
    fn show(&self, id: &str) {
        let before = std::mem::replace(&mut self.readers().shown, id.into());
        if before != id && !self.db().task(&before).is_ok_and(|t| t.status.is_open()) {
            self.readers().tasks.remove(&before);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        common::TestFolder,
        db::{Project, Status},
    };
    use std::fs;

    #[test]
    fn what_an_ended_task_said_is_kept_only_while_it_is_on_the_window() {
        let home = TestFolder::new();
        let engine = Engine::new(home.to_path_buf(), "no-program".into(), |_| {}).unwrap();
        let project =
            Project { id: "p".into(), name: "p".into(), path: "p".into(), is_pinned: false };
        engine.db().add_project(&project).unwrap();
        for id in ["a", "b", "c"] {
            let task = Task {
                id: id.into(),
                project: "p".into(),
                folder: home.join("nowhere").to_string_lossy().into_owned(),
                ..Default::default()
            };
            let turn = Turn { id: format!("turn-{id}"), ..Default::default() };
            fs::create_dir_all(engine.run(&turn.id).folder()).unwrap();
            let db = engine.db();
            db.create_task(&task).unwrap();
            db.create_turn(id, &turn).unwrap();
            db.set_status(id, Status::Running, None).unwrap();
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
}
