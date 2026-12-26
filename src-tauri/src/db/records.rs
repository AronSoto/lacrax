//! What the history keeps, as the rest of Lacrax and the window see it.

use super::Decision;
use crate::{
    ai::{Ai, Doing},
    common::Problem,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

#[derive(Serialize, Clone, Debug)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Project {
    pub id: String,
    /// The one of its folder, until the person gives it another.
    pub name: String,
    pub path: String,
    pub is_pinned: bool,
}

/// What the person can keep at the top of its part of the sidebar.
#[derive(Deserialize, Clone, Copy, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum Pinnable {
    Agent,
    Project,
    Task,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum Status {
    #[default]
    Queued,
    Running,
    Permission,
    Question,
    Review,
    Stopped,
    /// Its AI ran out of plan halfway.
    Limit,
    /// A chat with its answer: it goes on when the person writes, and waits for nobody.
    Idle,
    Done,
    Cancelled,
}

impl Status {
    /// An agent has it, or is about to.
    pub fn is_open(self) -> bool {
        matches!(self, Self::Queued | Self::Running | Self::Permission)
    }

    /// The person has nothing else to do in it.
    pub fn is_closed(self) -> bool {
        matches!(self, Self::Done | Self::Cancelled)
    }
}

#[derive(Serialize, Clone, Debug, Default)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Task {
    pub id: String,
    /// Empty: it is a chat, with no project, no copy and no branch.
    pub project: String,
    pub title: String,
    /// Its AI or the person gave it its title. Until then, it is what was asked for.
    pub is_named: bool,
    pub status: Status,
    /// What the person is asked for, depending on the status.
    #[cfg_attr(test, ts(type = "Decision | null"))]
    pub decision: Option<Decision>,
    pub branch: String,
    pub folder: String,
    pub base: String,
    pub session: String,
    pub session_started: bool,
    /// Who does it, from its first instruction to the last.
    pub ai: Ai,
    /// The agent of the person that does it, if it is not the AI as it comes.
    pub agent: String,
    pub model: String,
    pub actual_model: String,
    pub effort: String,
    pub permissions: String,
    pub tokens: u64,
    /// Those that changed. One that is not text counts no lines.
    pub files: u32,
    pub added: u32,
    pub removed: u32,
    pub created_at: i64,
    /// When it entered this status.
    pub since: i64,
    /// The person had it in front since then.
    pub is_seen: bool,
    pub is_pinned: bool,
    /// In the queue, it does not start before this moment: its AI has no plan left until then.
    pub starts_at: i64,
    /// The branch that the person had open when it was created.
    pub started_from: String,
    /// The branch of the person that already has its work, if there is one.
    pub merged_into: String,
    /// The person threw its work away: only what was said is left.
    pub discarded: bool,
    /// The address of its pull request, open or not. Empty: it never had one.
    pub pull_request: String,
    /// The last commit of its branch that went to GitHub.
    #[serde(skip)]
    pub uploaded: String,
    /// The last thing its agent did, while it works. It is not in the history.
    pub doing: Option<Doing>,
}

impl Task {
    pub fn is_chat(&self) -> bool {
        self.project.is_empty()
    }
}

/// Somebody that the person put together: a plugin of Claude Code, with a name and a face.
#[derive(Serialize, Clone, Debug, Default)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Agent {
    pub id: String,
    pub name: String,
    /// In a word or two, what it is for.
    pub job: String,
    pub about: String,
    /// The person chose its name and its job: no AI changes them.
    #[serde(skip)]
    pub is_named: bool,
    /// What its face is drawn from.
    pub face: String,
    /// The one that does its tasks.
    pub ai: Ai,
    pub model: String,
    pub effort: String,
    pub permissions: String,
    /// Nobody has created it yet: it takes no tasks.
    pub is_draft: bool,
    /// It was deleted. Its name and its face stay in the tasks it did.
    pub is_gone: bool,
    /// It has something for the person to look at.
    pub is_waiting: bool,
    pub is_pinned: bool,
    /// The AI that is putting it together, or changing it, right now.
    pub builder: Option<Ai>,
    /// What acts by itself in it, as the person approved it.
    #[serde(skip)]
    pub approved: String,
    #[serde(skip)]
    pub hooks_off: Vec<String>,
    #[serde(skip)]
    pub proposal: Option<Proposal>,
    #[serde(skip)]
    pub problem: Option<Problem>,
}

impl Agent {
    /// Its name, its job and what is said of it, once this is applied.
    pub fn after<'a>(&'a self, p: &'a Proposal) -> [&'a str; 3] {
        let or = |new: &'a str, old: &'a str| if new.trim().is_empty() { old } else { new.trim() };
        // What the person left blank is still up to its AI.
        let own =
            |new: &'a str, old: &'a str| if self.is_named { or(old, new) } else { or(new, old) };
        [own(&p.name, &self.name), own(&p.job, &self.job), or(&p.about, &self.about)]
    }
}

/// What an AI would change in an agent. Nothing of it is there until the person applies it.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(default)]
pub struct Proposal {
    pub id: String,
    pub name: String,
    pub job: String,
    pub about: String,
    /// Each file whole, or nothing if it goes away.
    pub files: BTreeMap<String, Option<String>>,
}

/// Something that the person asked of an agent, and what the AI that builds it answered.
#[derive(Clone, Debug)]
pub struct AgentTurn {
    pub id: String,
    pub agent: String,
    pub ai: Ai,
    pub instruction: String,
    pub answer: String,
    pub pid: u32,
    pub started_at: u64,
    pub closed: bool,
    pub asked_at: i64,
    pub images: u32,
    /// As they were kept for its AI: a file, by its copy.
    pub attached: Vec<Attached>,
    /// What it wrote, as the window reads it.
    pub made: Value,
}

/// An instruction that the person keeps to ask for it again.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct SavedTask {
    pub id: String,
    pub name: String,
    pub instruction: String,
    pub project: String,
    pub ai: Ai,
    /// Empty: that AI, as it comes.
    pub agent: String,
}

/// A file or a folder that the person gave with a message.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Attached {
    pub name: String,
    /// Where it was. What is read of a file is the copy that went with its message.
    pub path: String,
    pub is_folder: bool,
}

#[derive(Clone, Debug, Default)]
pub struct Turn {
    pub id: String,
    pub instruction: String,
    pub images: u32,
    pub attached: Vec<Attached>,
    pub pid: u32,
    pub started_at: u64,
    pub closed: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(default)]
pub struct Settings {
    pub theme: String,
    pub language: String,
    pub density: String,
    /// Who does the new tasks. The model and the effort are its own.
    pub ai: Ai,
    pub model: String,
    pub effort: String,
    pub permissions: String,
    pub permission_hours: u64,
    pub editor: String,
    pub claude: String,
    pub codex: String,
    /// GitHub CLI, when it is not where it is looked for.
    pub gh: String,
    pub notify_decision: bool,
    pub notify_done: bool,
    pub notify_error: bool,
    pub check_updates: bool,
    /// Closing the window leaves Lacrax next to the clock.
    pub stay_open: bool,
    pub sidebar_width: u32,
    /// What opens on the right of a page.
    pub panel_width: u32,
    /// The parts of the window that are folded. Not an enum: a new one would reset every setting.
    pub folded: Vec<String>,
    /// What was explained already, or put away for good. Not an enum either.
    pub seen: Vec<String>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            theme: "dark".into(),
            language: "system".into(),
            density: "comfortable".into(),
            ai: Ai::Claude,
            model: "opus".into(),
            effort: String::new(),
            permissions: "default".into(),
            permission_hours: 24,
            editor: "code".into(),
            claude: String::new(),
            codex: String::new(),
            gh: String::new(),
            notify_decision: true,
            notify_done: true,
            notify_error: true,
            check_updates: true,
            stay_open: true,
            sidebar_width: 236,
            panel_width: 324,
            folded: Vec::new(),
            seen: Vec::new(),
        }
    }
}

/// The tasks that one model finished, and how many needed nothing after the first instruction.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ModelRecord {
    /// As it names itself: "claude-opus-5-6".
    pub model: String,
    pub tasks: u32,
    pub first_try: u32,
}

#[derive(Serialize, Clone, Debug)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct AllowedCommand {
    pub project: String,
    pub command: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_settings_of_a_newer_lacrax_are_not_lost_for_one_ai() {
        let read = |text: &str| serde_json::from_str::<Settings>(text).unwrap();
        let newer = read(r#"{"theme": "light", "ai": "gemini"}"#);
        assert_eq!((newer.theme.as_str(), newer.ai), ("light", Ai::Claude));
        assert_eq!(read(r#"{"ai": "codex"}"#).ai, Ai::Codex);
        assert_eq!(read("{}").ai, Ai::Claude, "those of before there were two");
    }
}
