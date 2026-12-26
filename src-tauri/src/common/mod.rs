//! What every part uses: how a failure is told, the log, the clock and opening programs.

mod files;
mod log;
mod problem;
#[cfg(test)]
#[path = "../../tests/support/system.rs"]
pub(crate) mod system;
#[cfg(test)]
mod testing;
#[cfg(unix)]
mod unix;

pub(crate) use files::write_whole;
pub(crate) use log::Log;
pub use problem::{Problem, Reason};
#[cfg(test)]
pub(crate) use testing::TestFolder;
#[cfg(unix)]
pub(crate) use unix::{learn_path, own_session, see_off};

use std::{
    io,
    path::PathBuf,
    process::Command,
    sync::{Mutex, MutexGuard},
    time::{SystemTime, UNIX_EPOCH},
};

pub type Res<T> = Result<T, Problem>;

pub fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64)
}

/// Also when whoever had it broke: one task that fails leaves the others working.
pub(crate) fn lock<T: ?Sized>(what: &Mutex<T>) -> MutexGuard<'_, T> {
    what.lock().unwrap_or_else(|e| e.into_inner())
}

/// Keeps each process from opening a console window.
pub(crate) fn no_window(c: &mut Command) -> &mut Command {
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(c, 0x0800_0000);
    c
}

/// Opens a program in a console of its own, where the person answers it.
pub(crate) fn open_console(c: &mut Command) -> io::Result<()> {
    #[cfg(windows)]
    return std::os::windows::process::CommandExt::creation_flags(c, 0x0000_0010).spawn().map(drop);
    #[cfg(unix)]
    unix::open_terminal(c)
}

/// Makes the folder of Lacrax, and gives its real name: agents say that one, and it can have two.
pub fn make_home(home: PathBuf) -> PathBuf {
    // If it cannot be made, whoever opens what is inside tells why.
    let _ = std::fs::create_dir_all(&home);
    // The real name that Windows gives starts with "\\?\", and git does not take it.
    if cfg!(windows) { home } else { home.canonicalize().unwrap_or(home) }
}

/// The first of these files, in the PATH and then where their installers leave them.
pub fn find(names: &[&str], places: impl IntoIterator<Item = PathBuf>) -> Option<PathBuf> {
    let path = std::env::var_os("PATH").unwrap_or_default();
    // Without the PATH of the person, the usual places: `learn_path` may not get an answer.
    let usual = ["/usr/local/bin", "/opt/homebrew/bin"].iter().filter(|_| cfg!(unix));
    std::env::split_paths(&path)
        .chain(places)
        .chain(usual.map(PathBuf::from))
        .flat_map(|d| names.iter().map(move |n| d.join(n)))
        .find(|p| p.is_file())
}
