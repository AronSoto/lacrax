//! The program that asks for the permissions of the agents: a copy of this one.

use crate::{
    ai::Ai,
    db::{Db, Status, Task},
};
use std::{
    env::consts::EXE_SUFFIX,
    fs,
    path::{Path, PathBuf},
};

/// The settings of the turns at work: they name the program that asks for their permissions.
pub(super) fn helpers_in_use(home: &Path, db: &Db) -> Option<String> {
    let mut settings = String::new();
    // The one of Codex is open from beginning to end, and Windows does not delete what is open.
    let of_claude = |t: &&Task| t.status != Status::Queued && t.ai == Ai::Claude;
    for t in db.open_tasks().ok()?.iter().filter(of_claude) {
        let turn = db.turns(&t.id).ok()?.pop()?;
        let file = home.join("runs").join(turn.id).join("settings.json");
        settings.push_str(&fs::read_to_string(file).ok()?);
    }
    Some(settings)
}

/// A copy answers permissions: an installed program that is open cannot be updated.
pub(super) fn permission_helper(
    home: &Path,
    program: &Path,
    in_use: Option<&str>,
) -> std::io::Result<PathBuf> {
    let m = program.metadata()?;
    let stamp = m.modified()?.duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs());
    let dir = home.join("bin");
    let helper = dir.join(format!("permission-{stamp}-{}{EXE_SUFFIX}", m.len()));
    if !helper.exists() {
        fs::create_dir_all(&dir)?;
        // An agent opens its own only to ask: closed does not mean that nobody needs it.
        if let Some(in_use) = in_use {
            for old in fs::read_dir(&dir)?.flatten() {
                if !in_use.contains(&*old.file_name().to_string_lossy()) {
                    let _ = fs::remove_file(old.path());
                }
            }
        }
        // Whole or not at all: one cut halfway would deny everything from then on.
        let copy = helper.with_extension("tmp");
        copy_program(program, &copy)?;
        fs::rename(copy, &helper)?;
    }
    Ok(helper)
}

#[cfg(not(target_os = "macos"))]
fn copy_program(program: &Path, copy: &Path) -> std::io::Result<()> {
    fs::copy(program, copy).map(drop)
}

/// Without the note that it was downloaded, or a Mac would stop the copy until somebody allows it.
#[cfg(target_os = "macos")]
fn copy_program(program: &Path, copy: &Path) -> std::io::Result<()> {
    fs::write(copy, fs::read(program)?)?;
    fs::set_permissions(copy, program.metadata()?.permissions())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::TestFolder;

    #[test]
    fn only_the_helpers_that_nobody_needs_are_deleted() {
        let home = TestFolder::new();
        let (program, bin) = (home.join("new.exe"), home.join("bin"));
        fs::create_dir_all(&bin).unwrap();
        fs::write(&program, "the new one").unwrap();
        let names = || {
            let all = fs::read_dir(&bin).unwrap();
            let mut v: Vec<_> =
                all.map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
            v.sort();
            v
        };
        for old in ["permission-1-1.exe", "permission-2-2.exe"] {
            fs::write(bin.join(old), "old").unwrap();
        }
        // Without knowing who uses them, all stay.
        let helper = permission_helper(&home, &program, None).unwrap();
        assert_eq!(fs::read_to_string(&helper).unwrap(), "the new one");
        assert_eq!(names().len(), 3);

        fs::remove_file(&helper).unwrap();
        let settings = r#"{"command": "\"C:/home/bin/permission-2-2.exe\" permission"}"#;
        permission_helper(&home, &program, Some(settings)).unwrap();
        assert!(helper.exists() && bin.join("permission-2-2.exe").exists());
        assert_eq!(names().len(), 2);
    }

    #[test]
    #[cfg(target_os = "macos")]
    fn a_program_that_was_downloaded_leaves_a_helper_that_opens() {
        use std::process::Command;
        let home = TestFolder::new();
        let program = home.join("lacrax");
        fs::copy("/usr/bin/true", &program).unwrap();
        let note = |args: &[&str], file: &Path| {
            Command::new("xattr").args(args).arg(file).output().unwrap().status.success()
        };
        assert!(note(&["-w", "com.apple.quarantine", "0081;0;Safari;"], &program));
        let helper = permission_helper(&home, &program, None).unwrap();
        assert!(!note(&["-p", "com.apple.quarantine"], &helper));
        assert!(Command::new(helper).status().unwrap().success());
    }
}
