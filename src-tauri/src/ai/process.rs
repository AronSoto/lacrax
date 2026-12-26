//! The process of a turn, which outlives Lacrax: how it opens, is known again and stops.

use super::Run;
#[cfg(windows)]
use crate::common::no_window;
#[cfg(unix)]
use crate::common::{own_session, see_off};
use std::{
    fs::{self, File, OpenOptions},
    io,
    path::{Path, PathBuf},
    process::{Command, Stdio},
};
#[cfg(not(target_os = "linux"))]
use sysinfo::{Pid, ProcessesToUpdate, System};

/// What every agent is told, before what the person asks for.
pub const RULES: &str = "Nobody is in front of you while you work. If you need a decision from the person to go on, do not \
assume it: end your turn, and write its last line as plain text, with no code block and no bold, exactly like this: \
QUESTION: {\"question\": \"...\", \"options\": [\"...\", \"...\"]} \
Give 2 to 4 options, in the person's language. You work in a worktree of the repo with its own branch: \
do not switch branches or publish anything unless the person asks for it. \
It brings the .env files that git ignores, and nothing else that is not in git: install the dependencies if you \
need them, and when another file seems to be missing, say that your copy may not have it, not that the project lacks it. \
Answer what the person writes, and only that: a greeting or a question gets its answer, without looking in the project \
for work that nobody asked for.";

/// The same, in a chat: the person is there, and there is no project.
pub const CHAT: &str = "You are in a conversation with a person, who reads your answers in an app, as in any chat. Answer what \
they write, in their language, and only that. If something is not clear, ask them in plain text. There is no project here: \
your folder is empty, and only of this conversation. If they want work done in a project of theirs, tell them to choose it \
when they start a new chat, where it is done on a copy. If you write a file, say its name. Do not mention any of this \
unless it matters for the answer.";

pub struct Launch<'a> {
    pub run: &'a Run,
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
    /// What the person gave it: it reads there without asking, and only that.
    pub reads: &'a [PathBuf],
    /// It has no tools, and whatever it asked for would be denied.
    pub only_answers: bool,
}

/// The three files of a turn: what it reads, what it says and what fails.
pub fn write_to_files(c: &mut Command, run: &Run) -> io::Result<()> {
    let append_to = |path: PathBuf| OpenOptions::new().create(true).append(true).open(path);
    c.stdin(Stdio::from(File::open(run.instruction())?))
        .stdout(Stdio::from(append_to(run.events())?))
        .stderr(Stdio::from(append_to(run.errors())?));
    Ok(())
}

/// The images of a turn: 1.png, 2.png and 10.png, as the person put them.
pub fn images_of(run: &Run) -> Vec<PathBuf> {
    let all = fs::read_dir(run.attachments()).into_iter().flatten().flatten();
    let mut images: Vec<_> = all.map(|e| e.path()).collect();
    images.sort_by_key(|p| p.file_stem().and_then(|n| n.to_str()?.parse::<u32>().ok()));
    images
}

/// Its pid and start time.
pub fn open(c: &mut Command) -> io::Result<(u32, u64)> {
    #[cfg(unix)]
    let c = own_session(c);
    let child = c.spawn()?;
    let pid = child.id();
    let since = started_at(pid).unwrap_or(0);
    #[cfg(unix)]
    see_off(child);
    Ok((pid, since))
}

/// In seconds. One that ended and that nobody has seen off yet does not count.
#[cfg(not(target_os = "linux"))]
fn started_at(pid: u32) -> Option<u64> {
    let (mut s, pid) = (System::new().ok()?, Pid::from_u32(pid));
    s.refresh_processes(ProcessesToUpdate::Some(&[pid]), true);
    let p = s.process(pid).filter(|p| p.status() != sysinfo::ProcessStatus::Zombie);
    p.map(|p| p.start_time())
}

/// In ticks since the machine started: an hour would change each time the clock is put right.
#[cfg(target_os = "linux")]
fn started_at(pid: u32) -> Option<u64> {
    let stat = std::fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
    // "4321 (name) S ...": the name can have anything, also a ")". What follows is in proc(5).
    let mut fields = stat.rsplit_once(") ")?.1.split(' ');
    let is_over = matches!(fields.next()?, "Z" | "X");
    fields.nth(18)?.parse().ok().filter(|_| !is_over)
}

/// Compares the start time too: pids are used again.
pub fn is_alive(pid: u32, since: u64) -> bool {
    pid != 0 && started_at(pid) == Some(since)
}

/// With everything it opened.
pub fn stop(pid: u32, since: u64) {
    if is_alive(pid, since) {
        #[cfg(windows)]
        let _ = no_window(&mut Command::new("taskkill"))
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .output();
        #[cfg(unix)]
        stop_family(pid);
    }
}

/// Its children, those of each one, and who was left in its session when their parent ended.
#[cfg(unix)]
fn stop_family(pid: u32) {
    use std::{collections::HashSet, thread::sleep, time::Duration};
    use sysinfo::{Pid, ProcessRefreshKind, ProcessStatus, ProcessesToUpdate, System};
    let mut family = HashSet::from([Pid::from_u32(pid)]);
    // More than once: whoever is not stopped yet can open another one, and nobody ends at once.
    for _ in 0..200 {
        let Ok(mut s) = System::new() else { return };
        s.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
        let mut known = 0;
        while known < family.len() {
            known = family.len();
            for (pid, p) in s.processes() {
                let of = [p.parent(), p.session_id()];
                if of.iter().flatten().any(|id| family.contains(id)) {
                    family.insert(*pid);
                }
            }
        }
        let is_over = |p: &sysinfo::Process| p.status() == ProcessStatus::Zombie;
        let left: Vec<_> = family.iter().filter_map(|id| s.process(*id)).collect();
        if left.iter().all(|p| is_over(p)) {
            return;
        }
        for p in left {
            p.kill();
        }
        sleep(Duration::from_millis(10));
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::common::TestFolder;
    use std::{
        fs,
        thread::sleep,
        time::{Duration, Instant},
    };

    fn until(what: &str, check: impl Fn() -> bool) {
        let start = Instant::now();
        while !check() {
            assert!(start.elapsed() < Duration::from_secs(20), "{what} never happened");
            sleep(Duration::from_millis(10));
        }
    }

    #[test]
    fn one_that_ends_is_not_taken_for_alive_nor_stays_behind() {
        let (pid, since) = open(Command::new("sleep").arg("0.2")).unwrap();
        assert!(is_alive(pid, since));
        assert!(!is_alive(pid, since + 1), "another one with its pid");
        until("its end", || !is_alive(pid, since));
        // SAFETY: a signal 0 only asks whether there is somebody to get it.
        until("its farewell", || unsafe { libc::kill(pid as i32, 0) } == -1);
    }

    #[test]
    fn stopping_one_stops_everything_it_opened() {
        let folder = TestFolder::new();
        // A child, one whose parent is no longer there, and one that left for its own session.
        let script = "sleep 60 & echo $! >> pids
            sh -c 'sleep 60 & echo $! >> pids'
            perl -MPOSIX -e 'POSIX::setsid(); exec \"sleep\", \"60\"' & echo $! >> pids
            wait";
        let mut c = Command::new("sh");
        let (pid, since) = open(c.args(["-c", script]).current_dir(&*folder)).unwrap();
        let pids = || -> Vec<u32> {
            let text = fs::read_to_string(folder.join("pids")).unwrap_or_default();
            text.lines().filter_map(|l| l.parse().ok()).collect()
        };
        until("its family", || pids().len() == 3);
        // SAFETY: it only asks which session a process is in.
        let session = |pid: u32| unsafe { libc::getsid(pid as i32) } as u32;
        // What closes the terminal of Lacrax does not reach it: it has a session of its own.
        assert_eq!(session(pid), pid);
        until("the one that leaves", || session(pids()[2]) == pids()[2]);
        stop(pid, since);
        assert!(!is_alive(pid, since));
        for pid in pids() {
            assert_eq!(started_at(pid), None, "{pid} goes on without anybody who knows it");
        }
    }
}
