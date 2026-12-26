//! What the person writes while an agent works: it reads it between two steps, or when it ends.

use super::{Engine, Event, ImageAttachment, Prompt, attached};
use crate::{
    ai::{permissions, said},
    common::{Reason, Res, now},
    db::{Attached, Status, Task, Turn},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    fs,
    path::{Path, PathBuf},
};
use uuid::Uuid;

#[derive(Serialize, Clone, Debug, Default)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Said {
    pub text: String,
    pub images: Vec<ImageAttachment>,
    pub attached: Vec<Attached>,
}

/// As it waits. Its images are apart: whoever looks whether there is something reads this often.
#[derive(Serialize, Deserialize)]
pub(super) struct Waiting {
    pub(super) text: String,
    pub(super) images: u32,
    pub(super) attached: Vec<Attached>,
}

/// Where what goes with a message waits.
fn beside(run: &Path, id: &str) -> PathBuf {
    said::folder(run).join(id)
}

fn read(run: &Path, id: &str, waiting: Value) -> Option<Said> {
    let Waiting { text, images, attached } = serde_json::from_value(waiting).ok()?;
    Some(Said { text, images: attached::read_images(&beside(run, id), images), attached })
}

impl Said {
    /// Several messages that go as one, in their order.
    pub(super) fn join(all: impl IntoIterator<Item = Self>) -> Self {
        let mut one = Self::default();
        for said in all {
            one.text = format!("{}\n\n{}", one.text, said.text.trim()).trim().to_owned();
            one.images.extend(said.images);
            one.attached.extend(said.attached);
        }
        one
    }
}

impl Engine {
    /// False: no agent is at work in it, and it goes as a message of its own.
    pub(super) fn say_midway(&self, id: &str, p: &Prompt, was_at_work: bool) -> Res<bool> {
        let _step = self.lock_step();
        let status = self.db().task(id)?.status;
        // It waits for something else that the person has not read yet.
        let waits = matches!(status, Status::Question | Status::Limit | Status::Stopped);
        if !status.is_open() && !(was_at_work && waits) {
            return Ok(false);
        }
        let text = p.text.trim();
        if text.is_empty() {
            return Err(Reason::PromptEmpty.into());
        }
        let run = self.run(&self.last_turn(id)?.id);
        // By their names they are in order.
        let said = format!("{:013}-{}", now(), Uuid::new_v4());
        fs::create_dir_all(said::folder(&run)).map_err(|e| Reason::PromptNotSaved.with(e))?;
        // The files as they are now, not as they will be when it ends.
        attached::keep_images(&beside(&run, &said), &p.images)?;
        let attached = attached::keep_files(&beside(&run, &said).join("files"), &p.attached)?;
        let one = Waiting { text: text.into(), images: p.images.len() as u32, attached };
        permissions::write_whole(&said::path(&run, &said), json!(one).to_string().as_bytes())?;
        (self.notify)(Event::Conversation(id.into()));
        Ok(true)
    }

    /// For the person to write it again. Nothing: its agent was faster.
    pub fn take_back(&self, task: &str, id: &str) -> Res<Option<Said>> {
        let _step = self.lock_step();
        let run = self.run(&self.last_turn(task)?.id);
        let found = said::waiting(&run).into_iter().find(|(known, _)| known == id);
        let said = found.filter(|_| said::remove(&run, id));
        (self.notify)(Event::Conversation(task.into()));
        Ok(said.and_then(|(id, said)| read(&run, &id, said)))
    }

    /// Those that its last turn did not get to read.
    pub(super) fn left_unsaid(&self, turn: &Turn) -> Vec<Said> {
        let run = self.run(&turn.id);
        let all = said::waiting(&run).into_iter();
        all.filter_map(|(id, said)| read(&run, &id, said)).collect()
    }

    /// They go in another turn, which already has them.
    pub(super) fn forget_unsaid(&self, turn: &Turn) {
        let run = self.run(&turn.id);
        for (id, _) in said::waiting(&run) {
            said::remove(&run, &id);
            let _ = fs::remove_dir_all(beside(&run, &id));
        }
    }

    /// It ended without reading something: that goes next, by itself. False: there was nothing.
    pub(super) fn go_on(&self, t: &Task, turn: &Turn) -> Res<bool> {
        let left = self.left_unsaid(turn);
        if left.is_empty() || self.is_leaving() {
            return Ok(false);
        }
        let all = Said::join(left);
        let next = self.prepare_turn(t.ai, &all.text, &all.images, &all.attached)?;
        self.end_turn(t, turn)?;
        {
            let db = self.db();
            db.create_turn(&t.id, &next)?;
            db.set_start(&t.id, 0)?;
            db.set_status(&t.id, Status::Queued, &Value::Null)?;
        }
        // Now that they are in the history: closing Lacrax in between loses none.
        self.forget_unsaid(turn);
        (self.notify)(Event::Tasks);
        (self.notify)(Event::Conversation(t.id.clone()));
        Ok(true)
    }
}
