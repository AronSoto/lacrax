//! The process of a turn, which outlives Lacrax: how it opens, is known again and stops.

use crate::common::no_window;
use std::{
    fs::{File, OpenOptions},
    io,
    path::{Path, PathBuf},
    process::{Command, Stdio},
};
use sysinfo::{Pid, ProcessesToUpdate, System};

/// What every agent is told, before what the person asks for.
pub const RULES: &str = "Nobody is in front of you while you work. If you need a decision from the person to go on, do not \
assume it: end your turn, and write its last line as plain text, with no code block and no bold, exactly like this: \
QUESTION: {\"question\": \"...\", \"options\": [\"...\", \"...\"]} \
Give 2 to 4 options, in the person's language. You work in a worktree of the repo with its own branch: \
do not switch branches or publish anything unless the person asks for it. \
It brings the .env files that git ignores, and nothing else that is not in git: install the dependencies if you \
need them, and when another file seems to be missing, say that your copy may not have it, not that the project lacks it.";

pub struct Launch<'a> {
    pub run: &'a Path,
    pub folder: &'a Path,
    pub session: &'a str,
    pub is_new: bool,
    pub model: &'a str,
    pub effort: &'a str,
    pub permissions: &'a str,
    pub seconds: u64,
    /// What it is told besides the instruction of the person.
    pub rules: &'a str,
    /// The folder of the agent that does it. Without it, it is the AI as it comes.
    pub plugin: Option<&'a Path>,
    /// It has no tools, and whatever it asked for would be denied.
    pub only_answers: bool,
}

/// The first of these files, in the PATH and then where their installers leave them.
pub fn find(names: &[&str], places: impl IntoIterator<Item = PathBuf>) -> Option<PathBuf> {
    let path = std::env::var_os("PATH").unwrap_or_default();
    std::env::split_paths(&path)
        .chain(places)
        .flat_map(|d| names.iter().map(move |n| d.join(n)))
        .find(|p| p.is_file())
}

/// The three files of a turn: what it reads, what it says and what fails.
pub fn write_to_files(c: &mut Command, run: &Path) -> io::Result<()> {
    let append_to = |n: &str| OpenOptions::new().create(true).append(true).open(run.join(n));
    c.stdin(Stdio::from(File::open(run.join("instruction.txt"))?))
        .stdout(Stdio::from(append_to("events.jsonl")?))
        .stderr(Stdio::from(append_to("err.log")?));
    Ok(())
}

/// Its pid and start time.
pub fn open(c: &mut Command) -> io::Result<(u32, u64)> {
    let pid = c.spawn()?.id();
    Ok((pid, started_at(pid).unwrap_or(0)))
}

fn started_at(pid: u32) -> Option<u64> {
    let (mut s, pid) = (System::new().ok()?, Pid::from_u32(pid));
    s.refresh_processes(ProcessesToUpdate::Some(&[pid]), true);
    s.process(pid).map(|p| p.start_time())
}

/// Compares the start time too: Windows reuses pids.
pub fn is_alive(pid: u32, since: u64) -> bool {
    pid != 0 && started_at(pid) == Some(since)
}

pub fn stop(pid: u32, since: u64) {
    if is_alive(pid, since) {
        let mut c = Command::new("taskkill");
        let _ = no_window(&mut c).args(["/PID", &pid.to_string(), "/T", "/F"]).output();
    }
}
