//! Worktrees, changes and files. Everything goes through the machine's own `git`.

use crate::{
    Res, no_window,
    problem::{Problem, Reason},
};
use serde::Serialize;
use std::{collections::BTreeSet, fs, path::Path, process::Command, thread, time::Duration};

const MAX_LINES: u64 = 1024 * 1024;

fn output(folder: &Path, args: &[&str]) -> Res<Vec<u8>> {
    let mut c = Command::new("git");
    let s = no_window(&mut c)
        .args(["-c", "core.quotepath=off", "-c", "core.longpaths=true"])
        .args(args)
        .current_dir(folder)
        .output()
        .map_err(|e| Reason::GitMissing.with(e))?;
    if s.status.success() {
        Ok(s.stdout)
    } else {
        Err(Reason::GitFailed.with(String::from_utf8_lossy(&s.stderr).trim()))
    }
}

fn git(folder: &Path, args: &[&str]) -> Res<String> {
    output(folder, args).map(|s| String::from_utf8_lossy(&s).into_owned())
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
    // On its own, so that what is undone below is only what was made here.
    git(repo, &["branch", "--no-track", branch, &base])
        .map_err(|e| Reason::WorktreeFailed.with(e.detail))?;
    if let Err(e) = add_worktree(repo, target, branch) {
        let _ = git(repo, &["branch", "-D", branch]);
        return Err(e);
    }
    Ok(base)
}

/// Puts the copy of a closed task back in its place, as its branch says.
pub fn restore_worktree(repo: &Path, target: &Path, branch: &str) -> Res<()> {
    if !branch_exists(repo, branch) {
        return Err(Reason::BranchMissing.with(branch));
    }
    forget_worktree(repo, target);
    if let Some(folder) = open_in(repo, branch)? {
        return Err(Reason::BranchInUse.with(folder));
    }
    add_worktree(repo, target, branch)
}

/// The folder that has this branch checked out.
fn open_in(repo: &Path, branch: &str) -> Res<Option<String>> {
    let all = git(repo, &["worktree", "list", "--porcelain"])?;
    // Each one is a few lines, and its folder is the first.
    let head = format!("branch refs/heads/{branch}");
    let found = all.split("\n\n").find(|w| w.lines().any(|l| l == head));
    let folder = found.and_then(|w| w.lines().next()?.strip_prefix("worktree "));
    Ok(folder.map(str::to_owned))
}

fn add_worktree(repo: &Path, target: &Path, branch: &str) -> Res<()> {
    let failed = |e: Problem| Reason::WorktreeFailed.with(e.detail);
    // Git undoes what it could not finish: anything still there is of somebody else.
    git(repo, &["worktree", "add", &target.to_string_lossy(), branch]).map_err(failed)?;
    bring_env_files(repo, target).map_err(|e| {
        forget_worktree(repo, target);
        failed(e)
    })
}

/// Git also keeps a note of each worktree: with an old one, it refuses to make it again.
fn forget_worktree(repo: &Path, target: &Path) {
    let _ = git(repo, &["worktree", "remove", "--force", &target.to_string_lossy()]);
}

/// Git does not keep them, and an agent without them says that the project has none.
fn bring_env_files(repo: &Path, target: &Path) -> Res<()> {
    // With --directory, a whole ignored folder such as node_modules is not walked.
    let ignored = git(
        repo,
        &["ls-files", "--others", "--ignored", "--exclude-standard", "--directory", "-z"],
    )?;
    for path in ignored.split('\0').filter(|p| is_env(p)) {
        // What git does not ignore there too, the agent could commit.
        if !is_ignored(target, path) {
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

fn is_env(path: &str) -> bool {
    path.rsplit('/').next().is_some_and(|name| name.starts_with(".env"))
}

fn is_ignored(folder: &Path, path: &str) -> bool {
    git(folder, &["check-ignore", "--quiet", "--", path]).is_ok()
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

/// Leaves in the branch what the copy has now. No other branch moves, wherever the agent went.
pub fn save(repo: &Path, copy: &Path, branch: &str, message: &str) -> Res<()> {
    let ask = |args: &[&str]| git(copy, args).map(|s| s.trim().to_owned());
    // Git names another repository inside without keeping it, or refuses: it stays out.
    let inside: Vec<String> =
        repos_inside(copy)?.iter().map(|p| format!(":(top,exclude,literal){p}")).collect();
    let mut add = vec!["-c", "core.safecrlf=false", "add", "--all", "--", "."];
    add.extend(inside.iter().map(String::as_str));
    ask(&add).or_else(|e| if unlock(copy) { ask(&add) } else { Err(e) })?;
    let name = format!("refs/heads/{branch}");
    // The agent may have renamed the branch, or be in one that has no commits yet.
    let tip = |of: &str| ask(&["rev-parse", "--verify", "--quiet", of]).ok();
    let (before, head) = (tip(&name), tip("HEAD"));
    let from = head.as_deref().or(before.as_deref()).unwrap_or("HEAD");
    let new = ["diff", "--cached", "--name-only", "--no-renames", "--diff-filter=A", "-z", from];
    for path in ask(&new)?.split('\0').filter(|p| is_env(p) && is_ignored(repo, p)) {
        // The agent changed what git ignores, but these are the keys of the person.
        ask(&["rm", "--cached", "--quiet", "--", path])?;
    }
    let tree = ask(&["write-tree"])?;
    let has = |commit: &str, older: &str| {
        commit == older || ask(&["merge-base", "--is-ancestor", older, commit]).is_ok()
    };
    let same =
        |commit: &str| ask(&["rev-parse", &format!("{commit}^{{tree}}")]) == Ok(tree.clone());
    let parents: Vec<&str> = match (&before, &head) {
        (Some(b), Some(h)) if has(b, h) => vec![b],
        (Some(b), Some(h)) if !has(h, b) => vec![b, h],
        (_, Some(h)) => vec![h],
        _ => vec![from],
    };
    let commit = if parents.len() == 1 && same(parents[0]) {
        parents[0].to_owned()
    } else {
        // Not "git commit": it would run the hooks of the person and ask for their signature.
        let mut args = vec!["commit-tree", &tree, "-m", message];
        args.extend(parents.iter().flat_map(|p| ["-p", p]));
        // Git makes no commit for somebody who never told it their name.
        let who = ["-c", "user.name=Lacrax", "-c", "user.email=lacrax@localhost"];
        ask(&args).or_else(|_| ask(&[&who[..], &args].concat()))?
    };
    if before.as_ref() != Some(&commit) {
        // With the agent in another branch, the person may have opened this one.
        if let Some(other) = open_in(repo, branch)?.filter(|f| !same_folder(Path::new(f), copy)) {
            return Err(Reason::BranchInUse.with(other));
        }
        ask(&["update-ref", &name, &commit])?;
    }
    Ok(())
}

/// A git that was stopped halfway leaves its lock, and nobody else would ever take it off.
fn unlock(copy: &Path) -> bool {
    let lock = git(copy, &["rev-parse", "--git-path", "index.lock"]).unwrap_or_default();
    let lock = copy.join(lock.trim());
    let age = lock.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok());
    age.is_some_and(|age| age > Duration::from_secs(60)) && fs::remove_file(lock).is_ok()
}

/// The repositories inside that git sees as one thing, and not as files.
fn repos_inside(copy: &Path) -> Res<Vec<String>> {
    let all = git(copy, &["ls-files", "--others", "--exclude-standard", "-z"])?;
    Ok(all.split('\0').filter_map(|p| p.strip_suffix('/')).map(str::to_owned).collect())
}

/// Whether there is another repository inside, whose work is in no branch of this one.
pub fn holds_a_repo(copy: &Path) -> Res<bool> {
    let all = git(copy, &["ls-files", "--stage", "-z"])?;
    // What the agent added by itself, and submodules.
    let mut named = all.split('\0').filter(|l| l.starts_with("160000 "));
    let is_full =
        |l: &str| l.split('\t').nth(1).is_some_and(|p| copy.join(p).join(".git").exists());
    Ok(named.any(is_full) || !repos_inside(copy)?.is_empty())
}

/// Takes the copy out of its place, whole or not at all: Windows moves nothing that is open.
pub fn take_out(repo: &Path, copy: &Path, to: &Path) -> std::io::Result<()> {
    let mut moved = fs::rename(copy, to);
    // An antivirus holds what has just been written, for a moment.
    for _ in 0..5 {
        if moved.is_ok() {
            break;
        }
        thread::sleep(Duration::from_millis(100));
        moved = fs::rename(copy, to);
    }
    moved.map(|_| forget_worktree(repo, copy))
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FileChange {
    pub path: String,
    pub added: u32,
    pub removed: u32,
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

/// Where the work of a task is: in its copy while it has one, and after that in its branch.
pub enum Work<'a> {
    Copy(&'a Path),
    Branch(&'a Path, String),
}

impl<'a> Work<'a> {
    pub fn branch(repo: &'a Path, name: &str) -> Self {
        Self::Branch(repo, format!("refs/heads/{name}"))
    }

    /// Compares the start with the files as they are, or with how the branch ended.
    fn compare(&self, base: &str, how: &[&str], paths: &[&str]) -> Res<String> {
        let (folder, end) = match self {
            Self::Copy(folder) => (folder, None),
            Self::Branch(repo, end) => (repo, Some(end.as_str())),
        };
        let mut args = vec!["diff", "--no-renames"];
        args.extend(how);
        args.push(base);
        args.extend(end);
        args.push("--");
        args.extend(paths);
        git(folder, &args)
    }

    pub fn changes(&self, base: &str) -> Res<Vec<FileChange>> {
        let s = self.compare(base, &["--numstat", "-z"], &[])?;
        let mut v: Vec<FileChange> = s
            .split('\0')
            .filter_map(|l| {
                let mut p = l.splitn(3, '\t');
                let mut n = || p.next().map(|x| x.parse().unwrap_or(0));
                let (added, removed) = (n()?, n()?);
                Some(FileChange { path: p.next()?.to_owned(), added, removed })
            })
            .collect();
        for path in self.untracked()? {
            let added = self.read(&path).map(|t| t.lines().count() as u32).unwrap_or(0);
            v.push(FileChange { path, added, removed: 0 });
        }
        v.sort_by(|a, b| a.path.cmp(&b.path));
        Ok(v)
    }

    pub fn diff(&self, base: &str, path: &str) -> Res<Vec<DiffLine>> {
        if self.untracked()?.iter().any(|r| r == path) {
            let t = self.read(path)?;
            return Ok(t
                .lines()
                .zip(1..)
                .map(|(l, n)| DiffLine { sign: '+', n: Some(n), text: l.to_owned() })
                .collect());
        }
        let s = self.compare(base, &["--no-color", "--no-ext-diff"], &[path])?;
        let v = diff_lines(&s);
        if v.is_empty() && s.contains("Binary files") {
            return Err(Reason::FileBinary.into());
        }
        Ok(v)
    }

    /// What the agent made and git does not know yet. In a branch, git knows everything.
    fn untracked(&self) -> Res<Vec<String>> {
        let Self::Copy(folder) = self else { return Ok(Vec::new()) };
        let s = git(folder, &["ls-files", "--others", "--exclude-standard", "-z"])?;
        Ok(s.split('\0').filter(|r| !r.is_empty()).map(str::to_owned).collect())
    }

    pub fn files(&self) -> Res<Vec<String>> {
        let s = match self {
            Self::Copy(folder) => {
                git(folder, &["ls-files", "--cached", "--others", "--exclude-standard", "-z"])?
            }
            Self::Branch(repo, end) => git(repo, &["ls-tree", "-r", "--name-only", "-z", end])?,
        };
        let all: BTreeSet<&str> = s.split('\0').filter(|r| !r.is_empty()).collect();
        let is_there = |r: &&str| !matches!(self, Self::Copy(f) if !f.join(r).is_file());
        Ok(all.into_iter().filter(is_there).take(20_000).map(str::to_owned).collect())
    }

    pub fn read(&self, path: &str) -> Res<String> {
        let failed = |e: std::io::Error| Reason::FileUnreadable.with(e);
        let bytes = match self {
            Self::Copy(folder) => {
                let p = folder.join(path).canonicalize().map_err(failed)?;
                if !p.starts_with(folder.canonicalize().map_err(failed)?) {
                    return Err(Reason::FileOutside.into());
                }
                if p.metadata().map_err(failed)?.len() > MAX_LINES {
                    return Err(Reason::FileTooBig.into());
                }
                fs::read(p).map_err(failed)?
            }
            Self::Branch(repo, end) => {
                let file = format!("{end}:{path}");
                let failed = |e: Problem| Reason::FileUnreadable.with(e.detail);
                let size = git(repo, &["cat-file", "-s", &file]).map_err(failed)?;
                if size.trim().parse::<u64>().is_ok_and(|n| n > MAX_LINES) {
                    return Err(Reason::FileTooBig.into());
                }
                output(repo, &["cat-file", "blob", &file]).map_err(failed)?
            }
        };
        String::from_utf8(bytes).map_err(|_| Reason::FileBinary.into())
    }
}

fn diff_lines(diff: &str) -> Vec<DiffLine> {
    let (mut n, mut inside, mut v) = (0u32, false, Vec::new());
    for l in diff.lines() {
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
    v
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{path::PathBuf, time::SystemTime};

    /// A repo of the person and the copy of a task, with something the agent left unsaved.
    struct Place(PathBuf);

    impl Place {
        fn new() -> Self {
            let place =
                Self(std::env::temp_dir().join(format!("lacrax-git-{}", uuid::Uuid::new_v4())));
            fs::create_dir_all(place.repo()).unwrap();
            place.at_repo(&["init", "-q"]);
            fs::write(place.repo().join("a.txt"), "a\n").unwrap();
            place.at_repo(&["add", "."]);
            place.at_repo(&["commit", "-qm", "start"]);
            place.at_repo(&["branch", "of-the-person"]);
            create_worktree(&place.repo(), &place.copy(), "lacrax/x").unwrap();
            fs::write(place.copy().join("new.txt"), "new\n").unwrap();
            place
        }
        fn repo(&self) -> PathBuf {
            self.0.join("shop")
        }
        fn copy(&self) -> PathBuf {
            self.0.join("copy")
        }
        fn at_repo(&self, args: &[&str]) -> String {
            run(&self.repo(), args)
        }
        fn at_copy(&self, args: &[&str]) -> String {
            run(&self.copy(), args)
        }
        fn save(&self) {
            save(&self.repo(), &self.copy(), "lacrax/x", "the title").unwrap();
        }
        fn saved(&self) -> Vec<String> {
            Work::branch(&self.repo(), "lacrax/x").files().unwrap()
        }
        fn commits(&self) -> usize {
            self.at_repo(&["rev-list", "--count", "lacrax/x"]).parse().unwrap()
        }
    }

    impl Drop for Place {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn run(folder: &Path, args: &[&str]) -> String {
        let who = ["-c", "user.name=p", "-c", "user.email=p@example.invalid"];
        git(folder, &[&who, args].concat()).unwrap().trim().to_owned()
    }

    #[test]
    fn what_is_saved_twice_is_one_commit_and_nothing_new_is_none() {
        let p = Place::new();
        p.save();
        p.save();
        assert_eq!((p.commits(), p.saved().join(" ").as_str()), (2, "a.txt new.txt"));
        assert_eq!(p.at_copy(&["status", "--porcelain"]), "");
    }

    #[test]
    fn work_done_in_another_branch_ends_in_its_own_and_moves_no_other() {
        let p = Place::new();
        // The agent made a branch of its own, and left part of the work without a commit.
        p.at_copy(&["checkout", "-qb", "feature"]);
        p.at_copy(&["add", "."]);
        p.at_copy(&["commit", "-qm", "mine"]);
        fs::write(p.copy().join("late.txt"), "late\n").unwrap();
        let feature = p.at_repo(&["rev-parse", "feature"]);
        p.save();
        p.save();
        assert_eq!((p.commits(), p.saved().join(" ").as_str()), (3, "a.txt late.txt new.txt"));
        assert_eq!(p.at_repo(&["rev-parse", "feature"]), feature);
    }

    #[test]
    fn work_done_from_a_branch_of_the_person_keeps_both_histories() {
        let p = Place::new();
        p.at_copy(&["add", "."]);
        p.at_copy(&["commit", "-qm", "before leaving"]);
        let first = p.at_repo(&["rev-parse", "lacrax/x"]);
        p.at_repo(&["checkout", "-q", "of-the-person"]);
        p.at_repo(&["commit", "-q", "--allow-empty", "-m", "of the person"]);
        p.at_repo(&["checkout", "-q", "--detach"]);
        p.at_copy(&["checkout", "-q", "of-the-person"]);
        fs::write(p.copy().join("late.txt"), "late\n").unwrap();
        let theirs = p.at_repo(&["rev-parse", "of-the-person"]);
        p.save();
        p.save();
        // What it shows is what the person saw, and what was there before can still be reached.
        assert_eq!(p.saved(), ["a.txt", "late.txt"]);
        assert_eq!(
            p.at_repo(&["rev-parse", "lacrax/x^1", "lacrax/x^2"]),
            format!("{first}\n{theirs}")
        );
        assert_eq!(p.at_repo(&["rev-parse", "of-the-person"]), theirs);
    }

    #[test]
    fn the_keys_of_the_person_are_not_saved_even_if_the_agent_stops_ignoring_them() {
        let p = Place::new();
        fs::write(p.repo().join(".gitignore"), ".env\n").unwrap();
        for file in [".env", ".env.example", ".gitignore"] {
            fs::write(p.copy().join(file), "").unwrap();
        }
        p.save();
        assert_eq!(p.saved(), [".env.example", ".gitignore", "a.txt", "new.txt"]);
        // Nor does it look like something is left to save.
        p.save();
        assert_eq!(p.commits(), 2);
    }

    #[test]
    fn a_branch_that_the_person_has_open_is_told_from_any_other_failure() {
        let p = Place::new();
        p.save();
        take_out(&p.repo(), &p.copy(), &p.0.join("out")).unwrap();
        p.at_repo(&["checkout", "-q", "lacrax/x"]);
        let e = restore_worktree(&p.repo(), &p.copy(), "lacrax/x").unwrap_err();
        assert!(e.reason == Reason::BranchInUse && e.detail.ends_with("shop"), "{e:?}");
        p.at_repo(&["checkout", "-q", "of-the-person"]);
        restore_worktree(&p.repo(), &p.copy(), "lacrax/x").unwrap();
        assert!(p.copy().join("new.txt").exists());
    }

    #[test]
    fn a_copy_that_cannot_be_made_deletes_only_the_branch_made_for_it() {
        let p = Place::new();
        let failed = |branch: &str| {
            // Its place is taken by a file.
            let target = p.repo().join("a.txt");
            create_worktree(&p.repo(), &target, branch).unwrap_err().reason
        };
        assert_eq!(failed("of-the-person"), Reason::WorktreeFailed);
        assert!(branch_exists(&p.repo(), "of-the-person"));
        assert_eq!(failed("lacrax/y"), Reason::WorktreeFailed);
        assert!(!branch_exists(&p.repo(), "lacrax/y"));
    }

    #[test]
    fn a_renamed_branch_is_made_again() {
        let p = Place::new();
        p.at_copy(&["branch", "-m", "better-name"]);
        p.save();
        assert_eq!(p.saved(), ["a.txt", "new.txt"]);
    }

    #[test]
    fn an_old_lock_does_not_leave_the_task_open_for_ever() {
        let p = Place::new();
        let lock = p.copy().join(p.at_copy(&["rev-parse", "--git-path", "index.lock"]));
        let file = fs::File::create(&lock).unwrap();
        // One of now belongs to somebody.
        assert!(save(&p.repo(), &p.copy(), "lacrax/x", "the title").is_err());
        file.set_modified(SystemTime::now() - Duration::from_secs(120)).unwrap();
        drop(file);
        p.save();
        assert_eq!(p.saved(), ["a.txt", "new.txt"]);
    }

    #[test]
    fn another_repo_inside_is_noticed_since_git_does_not_keep_it() {
        let p = Place::new();
        assert!(!holds_a_repo(&p.copy()).unwrap());
        let inside = p.copy().join("inside");
        fs::create_dir(&inside).unwrap();
        run(&inside, &["init", "-q"]);
        run(&inside, &["commit", "-q", "--allow-empty", "-m", "x"]);
        // Git refuses to add one that has no commits yet.
        let started = p.copy().join("started");
        fs::create_dir(&started).unwrap();
        run(&started, &["init", "-q"]);
        fs::write(started.join("b.txt"), "b\n").unwrap();
        p.save();
        assert!(holds_a_repo(&p.copy()).unwrap());
        assert_eq!(p.saved(), ["a.txt", "new.txt"]);
    }

    #[test]
    fn the_keys_are_told_apart_even_when_they_look_like_a_file_that_is_gone() {
        let p = Place::new();
        fs::write(p.repo().join(".gitignore"), ".env\n").unwrap();
        fs::rename(p.copy().join("a.txt"), p.copy().join(".env")).unwrap();
        p.save();
        assert_eq!(p.saved(), ["new.txt"]);
    }

    #[test]
    fn work_left_in_a_branch_without_commits_is_saved_too() {
        let p = Place::new();
        p.at_copy(&["checkout", "-q", "--orphan", "pages"]);
        p.save();
        p.save();
        assert_eq!((p.commits(), p.saved().join(" ").as_str()), (2, "a.txt new.txt"));
    }

    #[test]
    fn a_branch_that_the_person_has_open_never_moves_under_them() {
        let p = Place::new();
        p.at_copy(&["checkout", "-qb", "feature"]);
        p.at_repo(&["checkout", "-q", "lacrax/x"]);
        let e = save(&p.repo(), &p.copy(), "lacrax/x", "the title").unwrap_err();
        assert!(e.reason == Reason::BranchInUse && e.detail.ends_with("shop"), "{e:?}");
        assert_eq!((p.commits(), p.at_repo(&["status", "--porcelain"]).as_str()), (1, ""));
        p.at_repo(&["checkout", "-q", "of-the-person"]);
        p.save();
        assert_eq!(p.saved(), ["a.txt", "new.txt"]);
    }

    #[test]
    fn a_copy_that_was_already_there_is_not_taken_for_a_failed_one() {
        let p = Place::new();
        assert!(create_worktree(&p.repo(), &p.copy(), "lacrax/y").is_err());
        assert!(p.copy().join("new.txt").exists());
    }

    #[test]
    fn a_folder_that_is_no_copy_is_told_apart_from_the_repo_around_it() {
        let p = Place::new();
        let inside = p.repo().join("inside");
        fs::create_dir(&inside).unwrap();
        assert!(is_worktree(&p.copy()) && !is_worktree(&inside) && !is_worktree(&p.0));
    }

    #[test]
    fn a_branch_reads_as_strictly_as_a_copy() {
        let p = Place::new();
        fs::write(p.copy().join("big.txt"), "x".repeat(MAX_LINES as usize + 1)).unwrap();
        fs::write(p.copy().join("bytes.bin"), [0, 159, 146, 150]).unwrap();
        p.save();
        let (copy, repo) = (p.copy(), p.repo());
        for work in [Work::Copy(&copy), Work::branch(&repo, "lacrax/x")] {
            let why = |path: &str| work.read(path).unwrap_err().reason;
            assert_eq!(why("big.txt"), Reason::FileTooBig);
            assert_eq!(why("bytes.bin"), Reason::FileBinary);
            assert_eq!(why("nothing.txt"), Reason::FileUnreadable);
            assert!(work.read("../shop/a.txt").is_err());
        }
    }
}
