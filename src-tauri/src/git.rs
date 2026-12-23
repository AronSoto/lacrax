//! Worktrees, changes and files. Everything goes through the machine's own `git`.

use crate::{Res, no_window, problem::Reason};
use serde::Serialize;
use std::{collections::BTreeSet, fs, path::Path, process::Command};

const MAX_LINES: u64 = 1024 * 1024;

fn git(folder: &Path, args: &[&str]) -> Res<String> {
    let mut c = Command::new("git");
    let s = no_window(&mut c)
        .args(["-c", "core.quotepath=off", "-c", "core.longpaths=true"])
        .args(args)
        .current_dir(folder)
        .output()
        .map_err(|e| Reason::GitMissing.with(e))?;
    if s.status.success() {
        Ok(String::from_utf8_lossy(&s.stdout).into_owned())
    } else {
        Err(Reason::GitFailed.with(String::from_utf8_lossy(&s.stderr).trim()))
    }
}

/// The root of the repo that holds the folder.
pub fn root(folder: &Path) -> Res<String> {
    let r = git(folder, &["rev-parse", "--show-toplevel"]).map_err(|_| Reason::NotARepo)?;
    git(folder, &["rev-parse", "--verify", "HEAD"]).map_err(|_| Reason::RepoWithoutCommits)?;
    Ok(r.trim().to_owned())
}

/// Creates the worktree with its branch and returns the commit it starts from.
pub fn create_worktree(repo: &Path, target: &Path, branch: &str) -> Res<String> {
    let base = git(repo, &["rev-parse", "HEAD"])?.trim().to_owned();
    git(repo, &["worktree", "add", "-b", branch, &target.to_string_lossy(), &base])
        .map_err(|e| Reason::WorktreeFailed.with(e.detail))?;
    if let Err(e) = bring_env_files(repo, target) {
        let _ = git(repo, &["worktree", "remove", "--force", &target.to_string_lossy()]);
        let _ = git(repo, &["branch", "-D", branch]);
        return Err(Reason::WorktreeFailed.with(e.detail));
    }
    Ok(base)
}

/// Git does not keep them, and an agent without them says that the project has none.
fn bring_env_files(repo: &Path, target: &Path) -> Res<()> {
    // With --directory, a whole ignored folder such as node_modules is not walked.
    let ignored = git(
        repo,
        &["ls-files", "--others", "--ignored", "--exclude-standard", "--directory", "-z"],
    )?;
    let is_env = |path: &&str| path.rsplit('/').next().is_some_and(|n| n.starts_with(".env"));
    for path in ignored.split('\0').filter(is_env) {
        // What git does not ignore there too, the agent could commit.
        if git(target, &["check-ignore", "--quiet", "--", path]).is_err() {
            continue;
        }
        let copy = target.join(path);
        copy.parent()
            .map_or(Ok(()), fs::create_dir_all)
            .and_then(|_| fs::copy(repo.join(path), &copy))
            .map_err(|e| Reason::FileUnreadable.with(format!("{path}: {e}")))?;
    }
    Ok(())
}

pub fn branch_exists(repo: &Path, branch: &str) -> bool {
    git(repo, &["rev-parse", "--verify", "--quiet", &format!("refs/heads/{branch}")]).is_ok()
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FileChange {
    pub path: String,
    pub added: u32,
    pub removed: u32,
}

fn untracked(folder: &Path) -> Res<Vec<String>> {
    let s = git(folder, &["ls-files", "--others", "--exclude-standard", "-z"])?;
    Ok(s.split('\0').filter(|r| !r.is_empty()).map(str::to_owned).collect())
}

pub fn changes(folder: &Path, base: &str) -> Res<Vec<FileChange>> {
    let s = git(folder, &["diff", "--numstat", "--no-renames", "-z", base])?;
    let mut v: Vec<FileChange> = s
        .split('\0')
        .filter_map(|l| {
            let mut p = l.splitn(3, '\t');
            let mut n = || p.next().map(|x| x.parse().unwrap_or(0));
            let (added, removed) = (n()?, n()?);
            Some(FileChange { path: p.next()?.to_owned(), added, removed })
        })
        .collect();
    for path in untracked(folder)? {
        let added = read_file(folder, &path).map(|t| t.lines().count() as u32).unwrap_or(0);
        v.push(FileChange { path, added, removed: 0 });
    }
    v.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(v)
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct DiffLine {
    /// "+", "-", " " or "@" where another part of the file starts.
    #[cfg_attr(test, ts(type = "'+' | '-' | ' ' | '@'"))]
    pub sign: char,
    pub n: Option<u32>,
    pub text: String,
}

pub fn diff(folder: &Path, base: &str, path: &str) -> Res<Vec<DiffLine>> {
    if untracked(folder)?.iter().any(|r| r == path) {
        let t = read_file(folder, path)?;
        return Ok(t
            .lines()
            .zip(1..)
            .map(|(l, n)| DiffLine { sign: '+', n: Some(n), text: l.to_owned() })
            .collect());
    }
    let s =
        git(folder, &["diff", "--no-color", "--no-ext-diff", "--no-renames", base, "--", path])?;
    let (mut n, mut inside, mut v) = (0u32, false, Vec::new());
    for l in s.lines() {
        if let Some(h) = l.strip_prefix("@@") {
            n = h
                .split('+')
                .nth(1)
                .and_then(|x| x.split([',', ' ']).next()?.parse().ok())
                .unwrap_or(1);
            inside = true;
            v.push(DiffLine { sign: '@', n: None, text: String::new() });
        } else if inside && !l.starts_with('\\') {
            let mut c = l.chars();
            let sign = c.next().unwrap_or(' ');
            v.push(DiffLine { sign, n: (sign != '-').then_some(n), text: c.as_str().to_owned() });
            n += u32::from(sign != '-');
        }
    }
    if v.is_empty() && s.contains("Binary files") {
        return Err(Reason::FileBinary.into());
    }
    Ok(v)
}

pub fn files(folder: &Path) -> Res<Vec<String>> {
    let s = git(folder, &["ls-files", "--cached", "--others", "--exclude-standard", "-z"])?;
    let v: BTreeSet<&str> = s.split('\0').filter(|r| !r.is_empty()).collect();
    Ok(v.into_iter().filter(|r| folder.join(r).is_file()).take(20_000).map(str::to_owned).collect())
}

pub fn read_file(folder: &Path, path: &str) -> Res<String> {
    let failed = |e: std::io::Error| Reason::FileUnreadable.with(e);
    let p = folder.join(path).canonicalize().map_err(failed)?;
    if !p.starts_with(folder.canonicalize().map_err(failed)?) {
        return Err(Reason::FileOutside.into());
    }
    if p.metadata().map_err(failed)?.len() > MAX_LINES {
        return Err(Reason::FileTooBig.into());
    }
    String::from_utf8(fs::read(p).map_err(failed)?).map_err(|_| Reason::FileBinary.into())
}
