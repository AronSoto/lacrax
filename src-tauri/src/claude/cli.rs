//! Finds, launches and stops the `claude` installed on this machine.

use crate::{
    ai::{self, Launch, RULES},
    common::{self, Reason, Res, no_window, open_console},
};
use serde::Serialize;
use serde_json::{Value, json};
use std::{
    fs,
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

const NAMES: &[&str] = if cfg!(windows) { &["claude.exe", "claude.cmd"] } else { &["claude"] };

/// The path chosen in settings or, without one, the first found on this machine.
pub fn locate(chosen: &str) -> Res<PathBuf> {
    if !chosen.is_empty() {
        let p = PathBuf::from(chosen);
        return if p.is_file() { Ok(p) } else { Err(Reason::ClaudeMoved.into()) };
    }
    let own = std::env::home_dir().map(|h| h.join(".local/bin"));
    common::find(NAMES, own).ok_or(Reason::ClaudeMissing.into())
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

pub fn launch(claude: &Path, program: &Path, l: &Launch) -> Res<(u32, u64)> {
    let forward_slashes = |p: &Path| p.to_string_lossy().replace('\\', "/");
    let hook = format!(
        "\"{}\" permission \"{}\" {}",
        forward_slashes(program),
        forward_slashes(l.run),
        l.seconds
    );
    let settings = l.run.join("settings.json");
    let contents = if l.only_answers {
        json!({"disableAllHooks": true})
    } else {
        json!({"hooks": {"PermissionRequest": [{"matcher": "*", "hooks": [
            // Leaves room for Lacrax to deny before Claude cuts the hook off.
            {"type": "command", "command": hook, "timeout": l.seconds + 60}
        ]}]}})
    };
    let failed = |e: std::io::Error| Reason::TaskNotPrepared.with(e);
    fs::create_dir_all(l.run.join("permissions")).map_err(failed)?;
    fs::write(&settings, contents.to_string()).map_err(failed)?;

    let mut c = command(claude);
    c.args(["-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages"])
        .args(["--permission-mode", l.permissions, "--settings"])
        .arg(&settings);
    if l.rules == RULES {
        c.args(["--append-system-prompt", RULES]);
    } else {
        // What a person wrote can be longer than what fits in a command line.
        let rules = l.run.join("rules.md");
        fs::write(&rules, l.rules).map_err(failed)?;
        c.arg("--append-system-prompt-file").arg(rules);
    }
    if l.only_answers {
        // It is told everything it needs each time: there is no conversation to go back to.
        c.args(["--tools", "", "--strict-mcp-config", "--no-session-persistence"]);
    } else {
        c.args([if l.is_new { "--session-id" } else { "--resume" }, l.session]);
    }
    if let Some(plugin) = l.plugin {
        c.arg("--plugin-dir").arg(plugin);
        // Its skills open their documents. What acts by itself stays out of what it can touch.
        let skills = Some(plugin.join("skills")).filter(|folder| folder.exists());
        c.args(skills.iter().flat_map(|folder| ["--add-dir".as_ref(), folder.as_os_str()]));
    }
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
    ai::write_to_files(c.current_dir(l.folder), l.run).map_err(failed)?;
    ai::open(&mut c).map_err(|e| Reason::ClaudeNotOpened.with(e))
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
    let opened = open_console(command(claude).args(["auth", "login"]));
    opened.map_err(|e| Reason::ClaudeNotOpened.with(e))
}

/// It brings its own new versions, but not when it only works for others, as it does for Lacrax.
pub fn update(claude: &Path, folder: &Path) -> Res<()> {
    let s = command(claude)
        .arg("update")
        .current_dir(folder)
        .stdin(Stdio::null())
        .output()
        .map_err(|e| Reason::ClaudeNotOpened.with(e))?;
    if s.status.success() {
        return Ok(());
    }
    let said = [&s.stderr, &s.stdout].map(|t| String::from_utf8_lossy(t).trim().to_owned());
    let said = said.into_iter().find(|t| !t.is_empty()).unwrap_or_default();
    Err(Reason::ClaudeNotUpdated.with(ai::truncate_text(&said, 400)))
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
