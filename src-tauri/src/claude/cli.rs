//! Finds, launches and stops the `claude` installed on this machine.

use crate::{Res, no_window, problem::Reason};
use serde::Serialize;
use serde_json::{Value, json};
use std::{
    fs::{self, File, OpenOptions},
    path::{Path, PathBuf},
    process::{Command, Stdio},
};
use sysinfo::{Pid, ProcessesToUpdate, System};

const RULES: &str = "Nobody is in front of you while you work. If you need a decision from the person to go on, do not \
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
}

/// The path chosen in settings or, without one, the first found on this machine.
pub fn locate(chosen: &str) -> Res<PathBuf> {
    if !chosen.is_empty() {
        let p = PathBuf::from(chosen);
        return if p.is_file() { Ok(p) } else { Err(Reason::ClaudeMoved.into()) };
    }
    let path = std::env::var_os("PATH").unwrap_or_default();
    std::env::split_paths(&path)
        .chain(std::env::home_dir().map(|h| h.join(".local/bin")))
        .flat_map(|d| ["claude.exe", "claude.cmd"].map(|n| d.join(n)))
        .find(|p| p.is_file())
        .ok_or(Reason::ClaudeMissing.into())
}

pub fn command(claude: &Path) -> Command {
    let mut c = Command::new(claude);
    no_window(&mut c);
    // When Lacrax was opened from a Claude session, its variables are not inherited.
    if std::env::var_os("CLAUDECODE").is_some() {
        for (k, _) in std::env::vars_os() {
            let n = k.to_string_lossy().to_uppercase();
            if n.starts_with("CLAUDE") || n.starts_with("ANTHROPIC") {
                c.env_remove(k);
            }
        }
    }
    c
}

/// Launches a turn that outlives Lacrax. Returns its pid and start time.
pub fn launch(claude: &Path, program: &Path, l: &Launch) -> Res<(u32, u64)> {
    let forward_slashes = |p: &Path| p.to_string_lossy().replace('\\', "/");
    let hook = format!(
        "\"{}\" permission \"{}\" {}",
        forward_slashes(program),
        forward_slashes(l.run),
        l.seconds
    );
    let settings = l.run.join("settings.json");
    let contents = json!({"hooks": {"PermissionRequest": [{"matcher": "*", "hooks": [
        // Leaves room for Lacrax to deny before Claude cuts the hook off.
        {"type": "command", "command": hook, "timeout": l.seconds + 60}
    ]}]}});
    let failed = |e: std::io::Error| Reason::TaskNotPrepared.with(e);
    fs::create_dir_all(l.run.join("permissions")).map_err(failed)?;
    fs::write(&settings, contents.to_string()).map_err(failed)?;
    let append_to =
        |n: &str| OpenOptions::new().create(true).append(true).open(l.run.join(n)).map_err(failed);

    let mut c = command(claude);
    c.args(["-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages"])
        .args(["--permission-mode", l.permissions, "--append-system-prompt", RULES])
        .arg("--settings")
        .arg(&settings)
        .args([if l.is_new { "--session-id" } else { "--resume" }, l.session]);
    if !l.model.is_empty() {
        c.args(["--model", l.model]);
    }
    if !l.effort.is_empty() {
        c.args(["--effort", l.effort]);
    }
    let attachments = l.run.join("attachments");
    if attachments.exists() {
        c.arg("--add-dir").arg(attachments);
    }
    let child = c
        .current_dir(l.folder)
        .stdin(Stdio::from(File::open(l.run.join("instruction.txt")).map_err(failed)?))
        .stdout(Stdio::from(append_to("events.jsonl")?))
        .stderr(Stdio::from(append_to("err.log")?))
        .spawn()
        .map_err(|e| Reason::ClaudeNotOpened.with(e))?;
    let pid = child.id();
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

#[derive(Serialize, Clone, Debug)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ExternalSession {
    pub folder: String,
    pub status: String,
    #[serde(skip)]
    pub session: String,
}

/// Sessions opened outside Lacrax. Read only.
pub fn external_sessions(claude: &Path) -> Res<Vec<ExternalSession>> {
    let s = command(claude)
        .args(["agents", "--json"])
        .stdin(Stdio::null())
        .output()
        .map_err(|e| Reason::ClaudeNotOpened.with(e))?;
    let v: Vec<Value> =
        serde_json::from_slice(&s.stdout).map_err(|e| Reason::ClaudeSilent.with(e))?;
    let t = |v: &Value, k: &str| v[k].as_str().unwrap_or_default().to_owned();
    Ok(v.iter()
        .map(|v| ExternalSession {
            folder: t(v, "cwd"),
            status: t(v, "status"),
            session: t(v, "sessionId"),
        })
        .collect())
}

/// The sign-in is of Claude Code, in a window of its own: Lacrax neither sees it nor takes part.
pub fn sign_in(claude: &Path) -> Res<()> {
    let mut c = command(claude);
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut c, 0x0000_0010);
    c.args(["auth", "login"]).spawn().map(drop).map_err(|e| Reason::ClaudeNotOpened.with(e))
}

pub fn version(claude: &Path) -> Res<String> {
    let s = command(claude)
        .arg("--version")
        .stdin(Stdio::null())
        .output()
        .map_err(|e| Reason::ClaudeNotOpened.with(e))?;
    let t = String::from_utf8_lossy(&s.stdout);
    t.split_whitespace().next().map(str::to_owned).ok_or(Reason::ClaudeSilent.into())
}
