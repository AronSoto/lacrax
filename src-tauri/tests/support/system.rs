//! What the tests do outside of Lacrax, and each system does in its own way.
#![allow(dead_code)]

use std::{fs, path::Path, process::Command};

/// A script that git runs by itself. Out of Windows it has to be a program.
pub(crate) fn write_hook(file: &Path, script: &str) {
    fs::write(file, script).unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(file, fs::Permissions::from_mode(0o755)).unwrap();
    }
}

/// Another name for a folder, that goes out of the one that holds it.
pub(crate) fn link_folder(link: &Path, to: &Path) {
    #[cfg(windows)]
    {
        let mut c = Command::new("cmd");
        let made = c.args(["/c", "mklink", "/J"]).args([link, to]).output().unwrap();
        assert!(made.status.success());
    }
    #[cfg(unix)]
    std::os::unix::fs::symlink(to, link).unwrap();
}

/// Only it, without the rest of its family: as when it fails.
pub(crate) fn kill(pid: u32) {
    let pid = pid.to_string();
    #[cfg(windows)]
    Command::new("taskkill").args(["/PID", &pid, "/F"]).output().unwrap();
    #[cfg(unix)]
    Command::new("kill").args(["-KILL", &pid]).output().unwrap();
}

/// Nobody can read it, until this is dropped.
pub(crate) fn unreadable(file: &Path) -> Held {
    hold(file, 0)
}

/// As a running program has it, until this is dropped: it can be read, not moved nor written over.
pub(crate) fn in_use(file: &Path) -> Held {
    #[cfg(windows)]
    return hold(file, 1);
    // There what is open moves all the same: what says no is its folder.
    #[cfg(unix)]
    hold(file.parent().unwrap(), 0o500)
}

#[cfg(windows)]
pub(crate) struct Held(fs::File);

#[cfg(windows)]
fn hold(file: &Path, share: u32) -> Held {
    use std::os::windows::fs::OpenOptionsExt;
    Held(fs::OpenOptions::new().read(true).share_mode(share).open(file).unwrap())
}

#[cfg(unix)]
pub(crate) struct Held(std::path::PathBuf, fs::Permissions);

#[cfg(unix)]
fn hold(path: &Path, mode: u32) -> Held {
    use std::os::unix::fs::PermissionsExt;
    let before = path.metadata().unwrap().permissions();
    fs::set_permissions(path, fs::Permissions::from_mode(mode)).unwrap();
    Held(path.into(), before)
}

#[cfg(unix)]
impl Drop for Held {
    fn drop(&mut self) {
        let _ = fs::set_permissions(&self.0, self.1.clone());
    }
}
