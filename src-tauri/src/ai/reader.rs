//! Reads what the agent of a turn writes, in parts: only what is new since last time.

use super::{Ai, Doing, Limit, Message, MessageKind, truncate_text};
use crate::common::Reason;
use serde_json::Value;
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::Path,
};

#[derive(Clone, Debug, PartialEq)]
pub struct Finish {
    pub error: bool,
    pub text: String,
    /// It ended because this window of the plan ran out.
    pub limit: Option<Limit>,
    /// What went wrong, when it was not the AI who said it.
    pub reason: Option<Reason>,
}

/// What a turn has said so far. Each AI fills it in from its own events.
#[derive(Default)]
pub struct EventReader {
    ai: Ai,
    position: u64,
    rest: Vec<u8>,
    pub folder: String,
    /// Where the files of its agent are, when it reads them with commands.
    pub agent: String,
    pub messages: Vec<Message>,
    pub partial: String,
    pub model: String,
    /// The conversation, when it is the AI who names it.
    pub session: String,
    pub initialized: bool,
    /// It said or did something of its own. Until then, nobody can say that it read the message.
    pub(crate) answered: bool,
    /// Its account has no session.
    pub(crate) signed_out: bool,
    pub tokens: u64,
    pub(crate) limits: Vec<Limit>,
    /// The window of the plan that let nothing else through.
    pub(crate) spent: Option<Limit>,
    pub finish: Option<Finish>,
    /// How many actions the window was told about.
    told: usize,
}

impl EventReader {
    pub fn new(ai: Ai, folder: &str) -> Self {
        Self { ai, folder: folder.to_owned(), ..Default::default() }
    }

    /// Returns true when there was something new.
    pub fn read(&mut self, path: &Path) -> bool {
        let Ok(mut f) = File::open(path) else { return false };
        let mut fresh = Vec::new();
        if f.seek(SeekFrom::Start(self.position)).is_err()
            || f.read_to_end(&mut fresh).is_err()
            || fresh.is_empty()
        {
            return false;
        }
        self.position += fresh.len() as u64;
        self.rest.extend(fresh);
        // The last line may be half written: it waits for the next read.
        let Some(cut) = self.rest.iter().rposition(|b| *b == b'\n') else { return true };
        let lines: Vec<u8> = self.rest.drain(..=cut).collect();
        for l in lines.split(|b| *b == b'\n') {
            if let Ok(v) = serde_json::from_slice::<Value>(l) {
                self.ai.on_event(self, &v);
            }
        }
        true
    }

    /// It failed before its AI read anything. Without plan it waits, which is another matter.
    pub fn went_unread(&self) -> bool {
        let failed = self.finish.as_ref().is_some_and(|f| f.error && f.limit.is_none());
        failed && !self.answered
    }

    /// The last action: between two of them it is still the best answer.
    pub fn doing(&self) -> Option<Doing> {
        let m = self.messages.iter().rfind(|m| m.kind == MessageKind::Action)?;
        let line = m.text.lines().next().unwrap_or_default();
        Some(Doing { verb: m.verb?, text: truncate_text(line, 200) })
    }

    /// Each figure once: said again later, it would hide a newer one.
    pub fn new_limits(&mut self) -> Vec<Limit> {
        std::mem::take(&mut self.limits)
    }

    /// True once for each new action.
    pub fn moved_on(&mut self) -> bool {
        let n = self.messages.iter().filter(|m| m.kind == MessageKind::Action).count();
        std::mem::replace(&mut self.told, n) != n
    }
}
