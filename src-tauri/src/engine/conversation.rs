//! What the window reads of a task: what was said in it, and what its agent is on.

use super::{Engine, said::Waiting};
use crate::{
    ai::{self, Doing, EventReader, Message, MessageKind, said},
    common::{Res, lock},
    db::Task,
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
        let mut v = Vec::new();
        let last = turns.last().map(|turn| turn.id.clone());
        for turn in turns {
            let run = self.run(&turn.id);
            v.push(Message {
                kind: MessageKind::User,
                text: turn.instruction.clone(),
                images: turn.images,
                attached: turn.attached.clone(),
                ..Default::default()
            });
            let start = v.len();
            self.with_reader(&t, &turn.id, |l| {
                l.read(&run.join("events.jsonl"));
                l.mark_allowed(&run, turn.closed);
                v.extend(l.messages.iter().cloned().filter_map(|mut m| {
                    if m.kind == MessageKind::Text {
                        m.text = ai::split_question(&m.text).0;
                    }
                    // Stopped, or never allowed: nobody can say that it was done.
                    m.unfinished = m.live && turn.closed;
                    m.live &= !turn.closed;
                    (m.kind != MessageKind::Text || !m.text.is_empty()).then_some(m)
                }));
                // What it managed to write stays, even if it is stopped halfway.
                if !l.partial.is_empty() {
                    let text = l.partial.split("QUESTION:").next().unwrap_or_default();
                    let text = text.trim_end_matches(['*', '`']).to_owned();
                    v.push(Message {
                        text,
                        live: !turn.closed,
                        at: u64::MAX,
                        ..Default::default()
                    });
                }
            });
            for (at, text) in said::heard(&run) {
                let i = v[start..].iter().position(|m| m.at >= at).map_or(v.len(), |i| start + i);
                v.insert(i, Message { kind: MessageKind::Said, text, at, ..Default::default() });
            }
            if last.as_ref() == Some(&turn.id) {
                v.extend(said::waiting(&run).into_iter().filter_map(|(id, one)| {
                    let one: Waiting = serde_json::from_value(one).ok()?;
                    Some(Message {
                        kind: MessageKind::Said,
                        text: one.text,
                        images: one.images,
                        attached: one.attached,
                        waiting: Some(id),
                        ..Default::default()
                    })
                }));
            }
        }
        Ok(v)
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
        db::{Project, Status, Turn},
    };
    use serde_json::Value;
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
                title: id.into(),
                is_named: true,
                status: Status::Queued,
                decision: Value::Null,
                branch: String::new(),
                folder: home.join("nowhere").to_string_lossy().into_owned(),
                base: String::new(),
                session: String::new(),
                session_started: false,
                ai: Default::default(),
                agent: String::new(),
                model: String::new(),
                actual_model: String::new(),
                effort: String::new(),
                permissions: String::new(),
                tokens: 0,
                files: 0,
                added: 0,
                removed: 0,
                created_at: 0,
                since: 0,
                is_seen: false,
                is_pinned: false,
                starts_at: 0,
                started_from: String::new(),
                merged_into: String::new(),
                discarded: false,
                pull_request: String::new(),
                uploaded: String::new(),
                doing: None,
            };
            let turn = Turn {
                id: format!("turn-{id}"),
                instruction: "do it".into(),
                images: 0,
                attached: Vec::new(),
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
}
