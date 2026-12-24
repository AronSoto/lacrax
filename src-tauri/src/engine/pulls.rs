//! Publishes the work of a closed task on GitHub, only when the person asks: nothing else leaves.

use super::{Engine, Event};
use crate::{
    claude::MessageKind,
    common::{Reason, Res, lock},
    db::Task,
    git::{self, GithubRemote},
    github::{self, Connection, Github, PullState, PullTarget},
};
use serde::Serialize;
use std::path::{Path, PathBuf};

/// What is known of the pull request of a task without asking GitHub.
#[derive(Serialize, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct PullOffer {
    /// "owner/name", where it would go. Empty: its project is not on GitHub.
    pub repo: String,
    /// It has one, and its branch has something that was not uploaded.
    pub is_behind: bool,
}

/// What is about to be published, for the person to read it before.
#[derive(Serialize, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct PullCheck {
    pub target: PullTarget,
    /// What its agent said at the end: the text it starts with.
    pub text: String,
    /// The commits of the person that go with it, since GitHub does not have them yet.
    pub own_commits: u32,
    /// The project checks something before each push, and Lacrax does not run it.
    pub skips_hook: bool,
}

#[derive(Serialize, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ProjectRepo {
    pub project: String,
    /// "owner/name", or empty when it is not on GitHub.
    pub repo: String,
}

/// The branch of a task as it is now, ready to go.
struct Upload {
    task: Task,
    folder: PathBuf,
    remote: GithubRemote,
    commit: String,
}

impl Engine {
    fn gh(&self) -> Res<PathBuf> {
        let chosen = self.db().settings().gh;
        github::locate(&chosen)
    }

    /// Whether GitHub CLI is there, and with whose account.
    pub fn github(&self) -> Res<Github> {
        match self.gh() {
            Ok(gh) => github::account(&gh, &self.home),
            Err(_) => Ok(Github { state: Connection::Missing, login: String::new() }),
        }
    }

    pub fn sign_in_github(&self) -> Res<()> {
        github::sign_in(&self.gh()?, &self.home)
    }

    pub fn project_repos(&self) -> Res<Vec<ProjectRepo>> {
        let projects = self.db().projects()?;
        let repo = |path: &str| {
            let path = Path::new(path);
            git::github_remote(path, &git::current_branch(path).unwrap_or_default())
        };
        let all = projects.into_iter();
        Ok(all
            .map(|p| ProjectRepo {
                repo: repo(&p.path).map_or_else(String::new, |r| r.repo),
                project: p.id,
            })
            .collect())
    }

    pub fn pull_offer(&self, id: &str) -> Res<PullOffer> {
        let _copies = self.lock_copies();
        let t = self.mergeable(id)?;
        let folder = self.repo_of(&t)?;
        let remote = git::github_remote(&folder, &t.started_from);
        let repo = remote.map(|r| r.repo).unwrap_or_default();
        let is_behind = !t.pull_request.is_empty() && git::tip(&folder, &t.branch)? != t.uploaded;
        Ok(PullOffer { repo, is_behind })
    }

    /// Asks GitHub where it would go, and says what would go with it. It uploads nothing.
    pub fn check_pull(&self, id: &str) -> Res<PullCheck> {
        let Upload { task, folder, remote, .. } = self.to_upload(id)?;
        let target =
            github::look(&self.gh()?, &self.home, &remote.repo, &task.branch, &task.started_from)?;
        // Lacrax closed before it wrote it down, or the person made it on their own.
        if !target.url.is_empty() && target.url != task.pull_request {
            self.note_pull(id, &target.url, None)?;
        }
        let said = self.conversation(id)?;
        let last = said.into_iter().rev().find(|m| m.kind == MessageKind::Text);
        Ok(PullCheck {
            target,
            text: last.map(|m| m.text).unwrap_or_default(),
            own_commits: git::commits_missing(&folder, &remote.name, &task.base)?,
            skips_hook: git::has_push_hook(&folder),
        })
    }

    /// How the pull request of a task is on GitHub, if it has one.
    pub fn pull_state(&self, id: &str) -> Res<Option<PullState>> {
        let url = self.db().task(id)?.pull_request;
        if url.is_empty() {
            return Ok(None);
        }
        github::pull_state(&self.gh()?, &self.home, &url).map(Some)
    }

    /// Uploads the branch, and creates its pull request unless it already has one open.
    pub fn publish(&self, id: &str, seen: &PullTarget, title: &str, text: &str) -> Res<()> {
        // One at a time: the second finds what the first one made.
        let _publishing = lock(&self.publishing);
        let Upload { task, folder, remote, commit } = self.to_upload(id)?;
        let gh = self.gh()?;
        // Again, since it goes out for others to read: it is what the person saw, or nothing.
        let target = github::look(&gh, &self.home, &remote.repo, &task.branch, &task.started_from)?;
        if target != *seen {
            return Err(Reason::PullChanged.into());
        }
        // If Lacrax closes from here on, the next try finds what was already done.
        git::push(&folder, &gh, &target.repo, &commit, &task.branch)?;
        let url = match target.url.as_str() {
            "" => github::create_pull(&gh, &self.home, &target, &task.branch, title, text)?,
            open => open.to_owned(),
        };
        self.note_pull(id, &url, Some(&commit))
    }

    /// With nothing uploaded now, what another upload has just written down stays.
    fn note_pull(&self, id: &str, url: &str, uploaded: Option<&str>) -> Res<()> {
        {
            let db = self.db();
            let before = db.task(id)?.uploaded;
            db.set_pull(id, url, uploaded.unwrap_or(&before))?;
        }
        (self.notify)(Event::Tasks);
        Ok(())
    }

    /// No lock is held after this: the network takes its time, and the other tasks go on.
    fn to_upload(&self, id: &str) -> Res<Upload> {
        let _copies = self.lock_copies();
        let task = self.mergeable(id)?;
        let folder = self.repo_of(&task)?;
        let remote = git::github_remote(&folder, &task.started_from).ok_or(Reason::NotOnGithub)?;
        let commit = git::tip(&folder, &task.branch)?;
        let keys = git::keys_to_upload(&folder, &remote.name, &commit)?;
        if !keys.is_empty() {
            return Err(Reason::KeysInBranch.with(keys.join(", ")));
        }
        Ok(Upload { task, folder, remote, commit })
    }
}
