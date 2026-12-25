//! Brings the work of a task to the folder of the person, who reads it before making the commit.

use super::{call, git, open_in, same_folder};
use crate::common::{Reason, Res};
use serde::Serialize;
use std::{collections::HashSet, fs, path::Path};

/// How a branch fits in the folder of the person, as both are now.
#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum Fit {
    Ready,
    /// All it has is already in the last commit.
    Merged,
    /// It is in the folder, waiting for the person to make the commit.
    Placed,
    /// Both changed the same lines.
    Clash,
    /// The person has changes with no commit.
    Changed,
    /// It would write over files of the person that git does not watch.
    InTheWay,
    NoBranch,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct MergeCheck {
    pub fit: Fit,
    /// The branch that the person has open.
    pub into: String,
    /// Those that stop it.
    pub files: Vec<String>,
}

/// The branch open in a folder, if there is one.
pub fn current_branch(folder: &Path) -> Option<String> {
    let name = git(folder, &["symbolic-ref", "--quiet", "--short", "HEAD"]).ok()?;
    Some(name.trim().to_owned())
}

pub fn check_merge(repo: &Path, branch: &str) -> Res<MergeCheck> {
    look(repo, branch).map(|(check, _)| check)
}

/// Leaves the changes in the folder, ready for a commit that only the person makes.
pub fn merge(repo: &Path, branch: &str, into: &str) -> Res<()> {
    // Again, since the person goes on working: what they saw may no longer be so.
    let (check, trees) = look(repo, branch)?;
    let files = || check.files.join(", ");
    match check.fit {
        Fit::NoBranch => return Err(Reason::NoBranchOpen.into()),
        _ if check.into != into => return Err(Reason::OtherBranchOpen.with(check.into)),
        Fit::Merged | Fit::Placed => return Ok(()),
        Fit::Clash => return Err(Reason::MergeClash.with(files())),
        Fit::Changed => return Err(Reason::FolderChanged.with(files())),
        Fit::InTheWay => return Err(Reason::FilesInTheWay.with(files())),
        Fit::Ready => {}
    }
    // Not "git merge", which would write over what git ignores, with nothing said.
    let done = git(repo, &["read-tree", "-m", "-u", &trees.before, &trees.after]);
    done.map(drop).map_err(|e| {
        // Something had a file open: git leaves those it had already written.
        let left = undo(repo, &trees).err().map_or(String::new(), |e| format!(" {}", e.detail));
        Reason::MergeFailed.with(format!("{}{left}", e.detail))
    })
}

/// Takes back what a merge wrote before it failed, and only that: the rest is of the person.
fn undo(repo: &Path, trees: &Trees) -> Res<()> {
    let all = git(repo, &["diff-tree", "-r", "--no-renames", "-z", &trees.before, &trees.after])?;
    let mut parts = all.split('\0');
    let (mut written, mut back, mut new) = (vec![], vec![], vec![]);
    while let (Some(about), Some(path)) = (parts.next(), parts.next()) {
        // ":100644 100644 <before> <after> M"
        let about: Vec<&str> = about.split(' ').collect();
        let (Some(after), Some(kind)) = (about.get(3), about.get(4)) else { continue };
        match (repo.join(path).symlink_metadata().is_ok(), *kind) {
            (false, "D") => back.push(path),
            (true, "A" | "M" | "T") => written.push((path, *after, *kind == "A")),
            _ => {}
        }
    }
    // As long as the command line of Windows takes.
    for some in written.chunks(50) {
        let mut ask = vec!["hash-object", "--"];
        ask.extend(some.iter().map(|(path, ..)| *path));
        let now = git(repo, &ask)?;
        for ((path, after, is_new), now) in some.iter().zip(now.lines()) {
            match (now == *after, is_new) {
                (true, true) => new.push(*path),
                (true, false) => back.push(*path),
                _ => {}
            }
        }
    }
    for path in new {
        fs::remove_file(repo.join(path)).map_err(|e| Reason::FileNotSaved.with(e))?;
    }
    for some in back.chunks(50) {
        let mut ask = vec!["checkout-index", "--force", "--index", "--"];
        ask.extend(some);
        git(repo, &ask)?;
    }
    Ok(())
}

#[derive(Default)]
struct Trees {
    before: String,
    after: String,
}

fn look(repo: &Path, branch: &str) -> Res<(MergeCheck, Trees)> {
    let found = |fit, into: &str, files| MergeCheck { fit, into: into.to_owned(), files };
    let Some(into) = current_branch(repo) else {
        return Ok((found(Fit::NoBranch, "", vec![]), Trees::default()));
    };
    let tip = format!("refs/heads/{branch}");
    if git(repo, &["rev-parse", "--verify", "--quiet", &tip]).is_err() {
        return Err(Reason::BranchMissing.with(branch));
    }
    let tree = |of: &str| git(repo, &["rev-parse", of]).map(|s| s.trim().to_owned());
    let before = tree("HEAD^{tree}")?;
    // It only writes objects: neither the folder nor a branch.
    let args = ["merge-tree", "--write-tree", "--no-messages", "--name-only", "-z", "HEAD", &tip];
    let merged = call(repo, &args)?;
    let text = String::from_utf8_lossy(&merged.stdout).into_owned();
    let mut parts = text.split('\0').filter(|p| !p.is_empty()).map(str::to_owned);
    let after = parts.next().unwrap_or_default();
    match merged.status.code() {
        Some(0) => {}
        Some(1) => return Ok((found(Fit::Clash, &into, parts.collect()), Trees::default())),
        Some(129) => return Err(Reason::GitTooOld.into()),
        _ => return Err(Reason::GitFailed.with(String::from_utf8_lossy(&merged.stderr).trim())),
    }
    let is_placed = || git(repo, &["diff-index", "--cached", "--quiet", &after, "--"]).is_ok();
    let (fit, files) = if after == before {
        (Fit::Merged, vec![])
    } else if is_placed() {
        (Fit::Placed, vec![])
    } else {
        let changed = changed_files(repo)?;
        let in_the_way =
            if changed.is_empty() { in_the_way(repo, &before, &after)? } else { vec![] };
        if !changed.is_empty() {
            (Fit::Changed, changed)
        } else if !in_the_way.is_empty() {
            (Fit::InTheWay, in_the_way)
        } else {
            (Fit::Ready, vec![])
        }
    };
    Ok((found(fit, &into, files), Trees { before, after }))
}

fn changed_files(repo: &Path) -> Res<Vec<String>> {
    let all = git(repo, &["status", "--porcelain", "--no-renames", "--untracked-files=no", "-z"])?;
    Ok(all.split('\0').filter_map(|l| l.get(3..)).map(str::to_owned).collect())
}

/// Those that git was told not to look at: it would write over them, and shows none as changed.
fn hidden(repo: &Path, before: &str, after: &str) -> Res<Vec<String>> {
    let all = git(repo, &["ls-files", "-v", "-z"])?;
    // "H" is a normal one. In small letters, or with an "S", it is not looked at.
    let is_hidden = |l: &&str| l.starts_with(|c: char| c.is_ascii_lowercase() || c == 'S');
    let hidden: HashSet<&str> =
        all.split('\0').filter(is_hidden).filter_map(|l| l.get(2..)).collect();
    if hidden.is_empty() {
        return Ok(vec![]);
    }
    let touched = git(repo, &["diff", "--name-only", "--no-renames", "-z", before, after])?;
    let is_there = |p: &&str| hidden.contains(p) && repo.join(p).symlink_metadata().is_ok();
    Ok(touched.split('\0').filter(is_there).map(str::to_owned).collect())
}

/// Git refuses to write over a file it does not know, but not over one it was told to ignore.
fn in_the_way(repo: &Path, before: &str, after: &str) -> Res<Vec<String>> {
    let new = ["diff", "--name-only", "--no-renames", "--diff-filter=A", "-z", before, after];
    let known = git(repo, &["ls-files", "-z"])?;
    // Windows does not tell a file from the same one in capitals.
    let known: HashSet<String> = known.split('\0').map(str::to_lowercase).collect();
    let is_in_the_way = |path: &&str| {
        let steps = path.match_indices('/').map(|(i, _)| &path[..i]).chain([*path]);
        // The first one that is not a folder on the way to it, or whatever is in its place.
        steps.into_iter().any(|step| {
            let there = repo.join(step).symlink_metadata();
            there.is_ok_and(|m| step == *path || !m.is_dir())
                && !known.contains(&step.to_lowercase())
        })
    };
    let new = git(repo, &new)?;
    let new = new.split('\0').filter(|p| !p.is_empty()).filter(is_in_the_way);
    let mut all: Vec<String> = new.map(str::to_owned).collect();
    all.extend(hidden(repo, before, after)?);
    Ok(all)
}

/// Where the work of the agent starts, once it has brought to its branch what others did.
pub fn moved_base(repo: &Path, copy: &Path, base: &str, started_from: &str) -> String {
    let ask = |folder: &Path, args: &[&str]| git(folder, args).ok().map(|s| s.trim().to_owned());
    let mut base = base.to_owned();
    let from = format!("refs/heads/{started_from}");
    for other in [ask(repo, &["rev-parse", "HEAD"]), Some(from)].into_iter().flatten() {
        let Some(shared) = ask(copy, &["merge-base", "HEAD", &other]) else { continue };
        // Never back: the person may have an older branch open.
        if shared != base && ask(copy, &["merge-base", "--is-ancestor", &base, &shared]).is_some() {
            base = shared;
        }
    }
    base
}

/// Whether somebody has the branch open outside the copy of its task.
pub fn open_elsewhere(repo: &Path, branch: &str, copy: &Path) -> Res<Option<String>> {
    Ok(open_in(repo, branch)?.filter(|f| !same_folder(Path::new(f), copy)))
}

/// Also while its copy has it open, which "git branch -D" would refuse.
pub fn delete_branch(repo: &Path, branch: &str) -> Res<()> {
    if !super::branch_exists(repo, branch) {
        return Ok(());
    }
    git(repo, &["update-ref", "-d", &format!("refs/heads/{branch}")]).map(drop)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        common::{TestFolder, system},
        git::{create_worktree, save},
    };
    use std::{fs, path::PathBuf};

    /// The folder of the person in "develop", and the copy of a task.
    struct Place(TestFolder);

    impl Place {
        fn new() -> Self {
            let p = Self(TestFolder::new());
            fs::create_dir_all(p.repo()).unwrap();
            p.run(&["init", "-q", "-b", "develop"]);
            p.write("a.txt", "one\ntwo\nthree\n");
            p.write(".gitignore", "local.db\ndist\n");
            p.commit();
            create_worktree(&p.repo(), &p.copy(), "lacrax/x").unwrap();
            p
        }
        fn repo(&self) -> PathBuf {
            self.0.join("shop")
        }
        fn copy(&self) -> PathBuf {
            self.0.join("copy")
        }
        fn run(&self, args: &[&str]) -> String {
            let own = "-c user.name=p -c user.email=p@example.invalid -c commit.gpgsign=false";
            let own: Vec<_> = own.split(' ').collect();
            git(&self.repo(), &[&own, args].concat()).unwrap().trim().to_owned()
        }
        fn write(&self, path: &str, text: &str) {
            fs::write(self.repo().join(path), text).unwrap();
        }
        fn read(&self, path: &str) -> String {
            fs::read_to_string(self.repo().join(path)).unwrap().replace('\r', "")
        }
        fn commit(&self) {
            self.run(&["add", "."]);
            self.run(&["commit", "-qm", "of the person"]);
        }
        /// What the agent leaves in its branch.
        fn agent(&self, path: &str, text: &str) {
            fs::write(self.copy().join(path), text).unwrap();
            git(&self.copy(), &["add", "--force", path]).unwrap();
            save(&self.repo(), &self.copy(), "lacrax/x", "x").unwrap();
        }
        fn fit(&self) -> (Fit, Vec<String>) {
            let check = check_merge(&self.repo(), "lacrax/x").unwrap();
            (check.fit, check.files)
        }
        fn merge(&self) -> Res<()> {
            merge(&self.repo(), "lacrax/x", "develop")
        }
        /// Everything of the person that a merge that is refused must leave as it was.
        fn picture(&self) -> [String; 3] {
            [
                self.run(&["rev-parse", "HEAD"]),
                self.run(&["status", "--porcelain", "--ignored"]),
                self.read("a.txt"),
            ]
        }
        fn refuses(&self, fit: Fit, files: &[&str], reason: Reason) {
            let before = self.picture();
            assert_eq!(self.fit(), (fit, files.iter().map(|f| f.to_string()).collect()));
            assert_eq!(self.merge().unwrap_err().reason, reason);
            assert_eq!(self.picture(), before, "it touched the folder");
        }
    }

    #[test]
    fn the_changes_arrive_ready_and_the_commit_is_of_the_person() {
        let p = Place::new();
        p.agent("a.txt", "one\ntwo\nTHREE\n");
        p.agent("new.txt", "new\n");
        // The person went on, in other lines.
        p.write("b.txt", "mine\n");
        p.commit();
        let head = p.run(&["rev-parse", "HEAD"]);
        assert_eq!(p.fit(), (Fit::Ready, vec![]));
        p.merge().unwrap();
        assert_eq!(p.run(&["rev-parse", "HEAD"]), head, "it made a commit");
        assert_eq!(p.run(&["status", "--porcelain"]), "M  a.txt\nA  new.txt");
        assert_eq!(
            (p.read("a.txt"), p.read("b.txt")),
            ("one\ntwo\nTHREE\n".into(), "mine\n".into())
        );
        assert_eq!(p.fit().0, Fit::Placed);
        // Still there while the person corrects something before the commit.
        p.write("new.txt", "better\n");
        assert_eq!(p.fit().0, Fit::Placed);
        p.merge().unwrap();
        assert_eq!(p.read("new.txt"), "better\n", "merged twice, it lost what the person wrote");
    }

    #[test]
    fn it_knows_what_is_already_in_however_it_got_there() {
        let p = Place::new();
        p.agent("a.txt", "one\ntwo\nTHREE\n");
        p.merge().unwrap();
        p.commit();
        assert_eq!(p.fit().0, Fit::Merged);
        p.write("b.txt", "later\n");
        p.commit();
        assert_eq!(p.fit().0, Fit::Merged);
        // Undone by the person: it can be asked for again.
        p.write("a.txt", "one\ntwo\nthree\n");
        p.commit();
        assert_eq!(p.fit().0, Fit::Ready);
    }

    #[test]
    fn a_clash_names_its_files() {
        let p = Place::new();
        p.agent("a.txt", "one\nAGENT\nthree\n");
        p.write("a.txt", "one\nPERSON\nthree\n");
        p.commit();
        p.refuses(Fit::Clash, &["a.txt"], Reason::MergeClash);
    }

    #[test]
    fn what_the_person_has_with_no_commit_is_never_mixed() {
        let p = Place::new();
        p.agent("new.txt", "new\n");
        p.write("a.txt", "half written");
        p.refuses(Fit::Changed, &["a.txt"], Reason::FolderChanged);
        p.run(&["add", "a.txt"]);
        p.refuses(Fit::Changed, &["a.txt"], Reason::FolderChanged);
    }

    #[test]
    fn a_file_that_git_does_not_keep_is_never_written_over() {
        for (path, theirs) in [("local.db", "local.db"), ("notes.txt", "notes.txt")] {
            let p = Place::new();
            p.agent(path, "of the agent\n");
            p.write(theirs, "of the person\n");
            p.refuses(Fit::InTheWay, &[path], Reason::FilesInTheWay);
            assert_eq!(p.read(theirs), "of the person\n");
        }
        // A file where the person has a folder, and the other way around.
        let p = Place::new();
        p.agent("dist", "of the agent\n");
        fs::create_dir(p.repo().join("dist")).unwrap();
        p.write("dist/mine.txt", "of the person\n");
        p.refuses(Fit::InTheWay, &["dist"], Reason::FilesInTheWay);
        assert_eq!(p.read("dist/mine.txt"), "of the person\n");

        let p = Place::new();
        fs::create_dir(p.copy().join("dist")).unwrap();
        p.agent("dist/a.txt", "of the agent\n");
        p.write("dist", "of the person\n");
        p.refuses(Fit::InTheWay, &["dist/a.txt"], Reason::FilesInTheWay);
        assert_eq!(p.read("dist"), "of the person\n");
    }

    #[test]
    fn what_git_was_told_not_to_look_at_is_not_written_over() {
        for mark in ["--assume-unchanged", "--skip-worktree"] {
            let p = Place::new();
            p.agent("a.txt", "of the agent\n");
            p.run(&["update-index", mark, "a.txt"]);
            p.write("a.txt", "of the person\n");
            p.refuses(Fit::InTheWay, &["a.txt"], Reason::FilesInTheWay);
        }
    }

    #[test]
    fn a_merge_that_cannot_end_takes_back_what_it_wrote() {
        let p = Place::new();
        p.write("gone.txt", "gone\n");
        fs::create_dir(p.repo().join("open")).unwrap();
        p.write("open/a.txt", "open\n");
        p.commit();
        git(&p.copy(), &["reset", "-q", "--hard", "develop"]).unwrap();
        for path in ["a.txt", "b/new.txt", "open/a.txt", "z.txt"] {
            fs::create_dir_all(p.copy().join("b")).unwrap();
            p.agent(path, "of the agent\n");
        }
        fs::remove_file(p.copy().join("gone.txt")).unwrap();
        save(&p.repo(), &p.copy(), "lacrax/x", "x").unwrap();
        let before = p.picture();
        let open = system::in_use(&p.repo().join("open/a.txt"));
        assert_eq!(p.merge().unwrap_err().reason, Reason::MergeFailed);
        assert_eq!(p.picture(), before);
        drop(open);
        p.merge().unwrap();
        assert_eq!(p.read("open/a.txt"), "of the agent\n");
    }

    #[test]
    fn undoing_leaves_what_the_person_has_just_written() {
        let p = Place::new();
        p.agent("a.txt", "of the agent\n");
        let (_, trees) = look(&p.repo(), "lacrax/x").unwrap();
        p.write("a.txt", "of the person\n");
        undo(&p.repo(), &trees).unwrap();
        assert_eq!(p.read("a.txt"), "of the person\n");
    }

    #[test]
    fn looking_does_not_take_the_lock_of_the_person() {
        let p = Place::new();
        p.agent("new.txt", "new\n");
        let index = p.repo().join(".git/index");
        // Written again with the same text: git would like to note it down.
        p.write("a.txt", "one\ntwo\nthree\n");
        let before = fs::metadata(&index).unwrap().modified().unwrap();
        assert_eq!(p.fit().0, Fit::Ready);
        assert_eq!(fs::metadata(&index).unwrap().modified().unwrap(), before);
    }

    #[test]
    fn what_others_did_is_not_told_as_of_the_agent() {
        let p = Place::new();
        let base = p.run(&["rev-parse", "HEAD"]);
        let now = || moved_base(&p.repo(), &p.copy(), &base, "develop");
        p.agent("a.txt", "one\nAGENT\nthree\n");
        p.write("theirs.txt", "theirs\n");
        p.commit();
        assert_eq!(now(), base, "the agent has not brought it yet");
        git(
            &p.copy(),
            &[
                "-c",
                "user.name=a",
                "-c",
                "user.email=a@example.invalid",
                "-c",
                "commit.gpgsign=false",
                "merge",
                "-q",
                "develop",
            ],
        )
        .unwrap();
        assert_eq!(now(), p.run(&["rev-parse", "develop"]));
        // With an older branch open, it stays where it was.
        p.run(&["switch", "-qc", "old", &base]);
        assert_eq!(now(), p.run(&["rev-parse", "develop"]));
        assert_eq!(
            moved_base(&p.repo(), &p.copy(), &p.run(&["rev-parse", "develop"]), ""),
            p.run(&["rev-parse", "develop"])
        );
    }

    #[test]
    fn it_goes_only_to_the_branch_that_the_person_saw() {
        let p = Place::new();
        p.agent("new.txt", "new\n");
        p.run(&["switch", "-qc", "other"]);
        let e = p.merge().unwrap_err();
        assert_eq!((e.reason, e.detail.as_str()), (Reason::OtherBranchOpen, "other"));
        p.run(&["switch", "-q", "--detach"]);
        p.refuses(Fit::NoBranch, &[], Reason::NoBranchOpen);
    }

    #[test]
    fn a_hook_that_comes_from_the_agent_does_not_run() {
        let p = Place::new();
        p.run(&["config", "core.hooksPath", ".husky"]);
        let ran = p.0.join("ran");
        fs::create_dir(p.copy().join(".husky")).unwrap();
        for hook in ["post-index-change", "post-merge", "post-checkout"] {
            let ran = ran.to_string_lossy().replace('\\', "/");
            let path = format!(".husky/{hook}");
            let script = format!("#!/bin/sh\necho {hook} >> '{ran}'\n");
            system::write_hook(&p.copy().join(&path), &script);
            p.agent(&path, &script);
        }
        p.merge().unwrap();
        let ran = fs::read_to_string(ran).unwrap_or_default();
        assert_eq!(ran, "", "it ran with no permission");
    }

    #[test]
    fn a_branch_is_deleted_also_with_its_copy_there_but_not_if_the_person_has_it_open() {
        let p = Place::new();
        p.agent("new.txt", "new\n");
        assert_eq!(open_elsewhere(&p.repo(), "lacrax/x", &p.copy()).unwrap(), None);
        delete_branch(&p.repo(), "lacrax/x").unwrap();
        delete_branch(&p.repo(), "lacrax/x").unwrap();
        assert_eq!(p.run(&["branch", "--format=%(refname:short)"]), "develop");
        assert_eq!(check_merge(&p.repo(), "lacrax/x").unwrap_err().reason, Reason::BranchMissing);
        p.run(&["switch", "-qc", "lacrax/y"]);
        assert!(open_elsewhere(&p.repo(), "lacrax/y", &p.copy()).unwrap().is_some());
    }
}
