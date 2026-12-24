//! Worktrees, changes and files. Everything goes through the machine's own `git`.

mod copies;
mod merge;
mod push;
mod work;

use crate::common::{Reason, Res, no_window};
pub use copies::*;
pub use merge::*;
pub use push::*;
use std::{
    path::Path,
    process::{Command, Output},
};
pub use work::*;

/// Git may look for them in the copy, where an agent could write one that nobody allowed.
const NO_HOOKS: [&str; 2] = ["-c", "core.hooksPath=/dev/null"];

fn command(folder: &Path) -> Command {
    let mut c = Command::new("git");
    no_window(&mut c)
        .args(["-c", "core.quotepath=off", "-c", "core.longpaths=true"])
        .args(NO_HOOKS)
        // Only looking must not take the lock that a git of the person may want.
        .arg("--no-optional-locks")
        .current_dir(folder);
    c
}

fn call(folder: &Path, args: &[&str]) -> Res<Output> {
    command(folder).args(args).output().map_err(|e| Reason::GitMissing.with(e))
}

fn output(folder: &Path, args: &[&str]) -> Res<Vec<u8>> {
    let s = call(folder, args)?;
    if s.status.success() {
        Ok(s.stdout)
    } else {
        Err(Reason::GitFailed.with(String::from_utf8_lossy(&s.stderr).trim()))
    }
}

fn git(folder: &Path, args: &[&str]) -> Res<String> {
    output(folder, args).map(|s| String::from_utf8_lossy(&s).into_owned())
}

/// "2.56.0.windows.1"
pub fn version() -> Res<String> {
    let said = git(&std::env::temp_dir(), &["--version"])?;
    Ok(said.trim().trim_start_matches("git version ").to_owned())
}

/// The root of the repo that holds the folder.
pub fn root(folder: &Path) -> Res<String> {
    let r = git(folder, &["rev-parse", "--show-toplevel"]).map_err(|_| Reason::NotARepo)?;
    git(folder, &["rev-parse", "--verify", "HEAD"]).map_err(|_| Reason::RepoWithoutCommits)?;
    Ok(r.trim().to_owned())
}

pub fn branch_exists(repo: &Path, branch: &str) -> bool {
    git(repo, &["rev-parse", "--verify", "--quiet", &format!("refs/heads/{branch}")]).is_ok()
}

fn same_folder(a: &Path, b: &Path) -> bool {
    a.canonicalize().is_ok_and(|a| b.canonicalize().is_ok_and(|b| a == b))
}

/// Whether the folder is a working tree of its own: in any other, git would use the one around it.
pub fn is_worktree(folder: &Path) -> bool {
    let top = git(folder, &["rev-parse", "--show-toplevel"]);
    top.is_ok_and(|top| same_folder(Path::new(top.trim()), folder))
}
