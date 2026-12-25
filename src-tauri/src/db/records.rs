//! What the history keeps, as the rest of Lacrax and the window see it.

use crate::ai::{Ai, Doing};
use serde::{Deserialize, Serialize};

#[derive(Serialize, Clone, Debug)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Project {
    pub id: String,
    pub name: String,
    pub path: String,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum Status {
    Queued,
    Running,
    Permission,
    Question,
    Review,
    Stopped,
    /// Its AI ran out of plan halfway.
    Limit,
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

#[derive(Serialize, Clone, Debug)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Task {
    pub id: String,
    pub project: String,
    pub title: String,
    pub status: Status,
    /// What the person is asked for, depending on the status.
    #[cfg_attr(test, ts(type = "Decision | null"))]
    pub decision: serde_json::Value,
    pub branch: String,
    pub folder: String,
    pub base: String,
    pub session: String,
    pub session_started: bool,
    /// Who does it, from its first instruction to the last.
    pub ai: Ai,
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

#[derive(Clone, Debug)]
pub struct Turn {
    pub id: String,
    pub instruction: String,
    pub images: u32,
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
    pub max_running: usize,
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
    pub queue_width: u32,
    /// "sidebar", "projects", "elsewhere". Not an enum: an unknown one would reset every setting.
    pub folded: Vec<String>,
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
            max_running: 4,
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
            queue_width: 340,
            folded: vec!["elsewhere".into()],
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
