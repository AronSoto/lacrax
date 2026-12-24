//! What every part uses: how a failure is told, the log, the clock and opening programs.

mod log;
mod problem;
#[cfg(test)]
mod testing;

pub(crate) use log::Log;
pub use problem::{Problem, Reason};
#[cfg(test)]
pub(crate) use testing::TestFolder;

use std::{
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

/// Gives a program a console of its own, where the person answers it.
pub(crate) fn own_window(c: &mut Command) -> &mut Command {
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(c, 0x0000_0010);
    c
}
