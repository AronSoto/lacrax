//! What went wrong, by its name: the window says it in the person's language.

use serde::{Deserialize, Serialize};
use std::fmt::Display;

/// Each one has its text in `src/utils/problems.ts`: without it, the window does not compile.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum Reason {
    Unexpected,
    HomeUnavailable,
    HistoryError,
    HistoryUnreadable,
    HistoryDamaged,
    HistoryNewer,
    HistoryBackup,
    HistoryMigration,
    ProjectMissing,
    ProjectNotSaved,
    /// It has tasks that are not closed.
    ProjectInUse,
    TaskMissing,
    TaskEmpty,
    TaskBusy,
    TaskOpen,
    TaskNotPrepared,
    TaskNotDeleted,
    PromptEmpty,
    PromptNotSaved,
    ImageType,
    ImageDamaged,
    AttachedTooBig,
    AttachedNotText,
    AttachedTooLong,
    PermissionMode,
    RequestGone,
    FileNotSaved,
    FileUnreadable,
    FileOutside,
    FileTooBig,
    FileBinary,
    GitMissing,
    GitFailed,
    NotARepo,
    RepoWithoutCommits,
    WorktreeFailed,
    WorkNotSaved,
    BranchMissing,
    BranchInUse,
    GitTooOld,
    NoBranchOpen,
    OtherBranchOpen,
    MergeClash,
    FolderChanged,
    FilesInTheWay,
    MergeFailed,
    WorkDiscarded,
    GithubMissing,
    GithubSignedOut,
    GithubSilent,
    GithubFailed,
    NotOnGithub,
    RepoHidden,
    RepoReadOnly,
    KeysInBranch,
    PullChanged,
    BranchTaken,
    PushFailed,
    PullFailed,
    ClaudeMissing,
    ClaudeMoved,
    ClaudeNotOpened,
    ClaudeSilent,
    ClaudeError,
    ClaudeSignedOut,
    ClaudeNotUpdated,
    CodexMissing,
    CodexMoved,
    CodexNotOpened,
    CodexSilent,
    CodexError,
    CodexSignedOut,
    /// It would not ask for every permission: nothing was started.
    CodexUnguarded,
    AgentMissing,
    AgentBusy,
    /// It is only a proposal: nobody has created it yet.
    AgentDraft,
    /// What it wrote is not something to build an agent with.
    AgentUnclear,
    /// A file that is not one of those of an agent, or not how it should be.
    AgentInvalid,
    /// It would act without asking.
    AgentUnsafe,
    /// What acts by itself is not what the person approved.
    AgentChanged,
    ProcessClosed,
    StoppedByPerson,
    EditorMissing,
    LinkInvalid,
    LinkFailed,
    NoticeFailed,
    UpdateUnknown,
    UpdateGone,
    UpdateOffline,
    UpdateUnsigned,
    UpdateFailed,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Problem {
    pub reason: Reason,
    /// What the system or an AI answered, as it came.
    pub detail: String,
}

impl Reason {
    pub fn with(self, detail: impl Display) -> Problem {
        Problem { reason: self, detail: detail.to_string() }
    }
}

impl From<Reason> for Problem {
    fn from(reason: Reason) -> Self {
        reason.with("")
    }
}
