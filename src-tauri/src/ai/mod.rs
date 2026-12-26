//! What every AI has in common, and which ones there are: `claude/` and `codex/`.

mod account;
mod messages;
pub mod permissions;
mod process;
mod reader;
mod run;
pub mod said;

pub use account::*;
pub use messages::*;
pub use process::*;
pub use reader::*;
pub use run::Run;

use crate::{
    claude, codex,
    common::{Problem, Reason, Res},
};
use permissions::PermissionRequest;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;
use std::path::{Path, PathBuf};

#[derive(Serialize, Clone, Copy, Default, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum Ai {
    #[default]
    Claude,
    Codex,
}

/// The settings of a newer Lacrax may name another one: that must not lose the rest of them.
impl<'de> Deserialize<'de> for Ai {
    fn deserialize<D: Deserializer<'de>>(from: D) -> Result<Self, D::Error> {
        Ok(Self::from_text(&String::deserialize(from)?).unwrap_or_default())
    }
}

impl Ai {
    pub const ALL: [Self; 2] = [Self::Claude, Self::Codex];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Claude => "claude",
            Self::Codex => "codex",
        }
    }

    pub fn from_text(text: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|ai| ai.as_str() == text)
    }

    /// The path chosen in settings or, without one, the first found on this machine.
    pub fn locate(self, chosen: &str) -> Res<PathBuf> {
        match self {
            Self::Claude => claude::locate(chosen),
            Self::Codex => codex::locate(chosen),
        }
    }

    pub fn version(self, program: &Path) -> Res<String> {
        match self {
            Self::Claude => claude::version(program),
            Self::Codex => codex::version(program),
        }
    }

    /// A few words for a conversation, by what the person wrote. Nothing: it has no subject yet.
    pub fn title(self, program: &Path, folder: &Path, said: &str) -> Res<Option<String>> {
        match self {
            Self::Claude => claude::title(program, folder, said),
            Self::Codex => codex::title(program, folder, said),
        }
    }

    /// How many days ago it brought its version, when that is up to it.
    pub fn age(self, program: &Path) -> Option<u32> {
        match self {
            Self::Claude => {
                let brought = program.metadata().and_then(|m| m.modified()).ok()?;
                Some((brought.elapsed().ok()?.as_secs() / 86400) as u32)
            }
            // Its app brings it.
            Self::Codex => None,
        }
    }

    pub fn update(self, program: &Path, folder: &Path) -> Res<()> {
        match self {
            Self::Claude => claude::update(program, folder),
            Self::Codex => Ok(()),
        }
    }

    /// Whose account it is, its models and what is left of the plan, without spending any.
    pub fn account(self, program: &Path, folder: &Path) -> Res<(Account, Vec<Limit>)> {
        match self {
            Self::Claude => claude::account(program, folder),
            Self::Codex => codex::account(program, folder),
        }
    }

    /// Its program signs in, in a window of its own: Lacrax neither sees it nor takes part.
    pub fn sign_in(self, program: &Path) -> Res<()> {
        match self {
            Self::Claude => claude::sign_in(program),
            Self::Codex => codex::sign_in(program),
        }
    }

    /// Launches a turn that outlives Lacrax. `helper` is the copy of this program that serves it.
    pub fn launch(self, program: &Path, helper: &Path, l: &Launch) -> Res<(u32, u64)> {
        match self {
            Self::Claude => claude::launch(program, helper, l),
            Self::Codex => codex::launch(program, helper, l),
        }
    }

    /// How an agent is told which skills it has. `own` are their folders, inside `place`.
    pub fn about_skills(self, plugin: &str, own: &[&str], place: &str) -> String {
        match self {
            Self::Claude => claude::plugin::about_skills(plugin, own, place),
            Self::Codex => codex::about_skills(plugin, own, place),
        }
    }

    pub(crate) fn on_event(self, reader: &mut EventReader, e: &Value) {
        match self {
            Self::Claude => claude::on_event(reader, e),
            Self::Codex => codex::on_event(reader, e),
        }
    }

    /// Whether this action is the one that a permission was asked for.
    pub(crate) fn is_about(self, asked: &Value, folder: &str, action: &Message) -> bool {
        match self {
            Self::Claude => claude::is_about(asked, folder, action),
            Self::Codex => codex::is_about(asked, action),
        }
    }

    /// The permission that waits in a turn, if there is one.
    pub fn pending(self, run: &Run, worktree: &Path) -> Option<PermissionRequest> {
        let (id, asked) = permissions::pending(run)?;
        Some(match self {
            Self::Claude => claude::permissions::describe(id, &asked, worktree),
            Self::Codex => codex::describe(id, &asked, worktree),
        })
    }

    /// Its account has no session, and nothing it is asked for gets through.
    pub fn signed_out(self) -> Reason {
        match self {
            Self::Claude => Reason::ClaudeSignedOut,
            Self::Codex => Reason::CodexSignedOut,
        }
    }

    /// What it said when it failed, as it came.
    pub fn said(self, text: &str) -> Problem {
        let reason = match self {
            Self::Claude => Reason::ClaudeError,
            Self::Codex => Reason::CodexError,
        };
        reason.with(truncate_text(text.trim(), 400))
    }
}
