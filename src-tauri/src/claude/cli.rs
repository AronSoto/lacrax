//! Finds, launches and stops the `claude` installed on this machine.

use crate::{
    ai::{self, Launch, RULES},
    common::{self, Reason, Res, no_window, open_console},
};
use base64::{Engine as _, prelude::BASE64_STANDARD};
use serde_json::json;
use std::{
    fs::{self, File},
    io,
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

/// A whole folder, as the rules of Claude Code write it: "Read(//c/Users/ana/brand/**)".
fn rule(tool: &str, folder: &Path) -> String {
    let path = folder.to_string_lossy().replace('\\', "/");
    let path = path.strip_prefix("//?/").unwrap_or(&path).trim_matches('/');
    let path = match path.split_once(':') {
        Some((disk, rest)) if disk.len() == 1 => format!("{}{rest}", disk.to_lowercase()),
        _ => path.to_owned(),
    };
    // Otherwise it would be a pattern, that also takes in the folder next to it.
    let path = ['[', '*', '?'].iter().fold(path, |p, c| p.replace(*c, &format!("\\{c}")));
    format!("{tool}(//{path}/**)")
}

/// By the name that the person gave and by the real one, if there is a link in between.
fn rules(tool: &str, folders: &[PathBuf]) -> Vec<String> {
    let both = |p: &PathBuf| [Some(rule(tool, p)), p.canonicalize().ok().map(|p| rule(tool, &p))];
    let mut all: Vec<_> = folders.iter().flat_map(both).flatten().collect();
    all.dedup();
    all
}

/// With no tools it cannot open them: they go inside of the message.
fn with_images(run: &Path) -> io::Result<Option<File>> {
    let images = ai::images_of(run);
    if images.is_empty() {
        return Ok(None);
    }
    let text = fs::read_to_string(run.join("instruction.txt"))?;
    let mut content = vec![json!({"type": "text", "text": text})];
    for path in images {
        let is_jpg = path.extension().is_some_and(|ext| ext == "jpg");
        let ext = path.extension().unwrap_or_default().to_string_lossy();
        let mime = format!("image/{}", if is_jpg { "jpeg" } else { &ext });
        let data = BASE64_STANDARD.encode(fs::read(&path)?);
        let source = json!({"type": "base64", "media_type": mime, "data": data});
        content.push(json!({"type": "image", "source": source}));
    }
    let message = json!({"type": "user", "message": {"role": "user", "content": content}});
    let file = run.join("message.json");
    fs::write(&file, format!("{message}\n"))?;
    File::open(file).map(Some)
}

pub fn launch(claude: &Path, program: &Path, l: &Launch) -> Res<(u32, u64)> {
    let [program, run] = [program, l.run].map(|p| p.to_string_lossy().replace('\\', "/"));
    let hook = format!("\"{program}\" permission \"{run}\" {}", l.seconds);
    let told = format!("\"{program}\" told \"{run}\"");
    let settings = l.run.join("settings.json");
    let contents = if l.only_answers {
        json!({"disableAllHooks": true})
    } else {
        let of = |tool: &str| rules(tool, l.reads);
        json!({
            "hooks": {
                "PermissionRequest": [{"matcher": "*", "hooks": [
                    // Leaves room for Lacrax to deny before Claude cuts the hook off.
                    {"type": "command", "command": hook, "timeout": l.seconds + 60}
                ]}],
                "PostToolBatch": [{"hooks": [{"type": "command", "command": told, "timeout": 10}]}],
            },
            // What the person gave is only to be read, whatever their own settings allow.
            "permissions": {"allow": of("Read"), "ask": of("Edit")},
        })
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
    ai::write_to_files(c.current_dir(l.folder), l.run).map_err(failed)?;
    if l.only_answers
        && let Some(message) = with_images(l.run).map_err(failed)?
    {
        c.args(["--input-format", "stream-json"]).stdin(message);
    }
    ai::open(&mut c).map_err(|e| Reason::ClaudeNotOpened.with(e))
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_that_was_given_is_named_whole_in_its_rule() {
        for (folder, expected) in [
            (r"C:\Users\ana\brand (2026)", "Read(//c/Users/ana/brand (2026)/**)"),
            (r"\\?\D:\", "Read(//d/**)"),
            ("/home/ana/brand/", "Read(//home/ana/brand/**)"),
            (r"C:\site\[id]", r"Read(//c/site/\[id]/**)"),
            ("/home/ana/a*", r"Read(//home/ana/a\*/**)"),
        ] {
            assert_eq!(rule("Read", Path::new(folder)), expected);
        }
    }
}
