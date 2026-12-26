//! An agent is a plugin of Claude Code. Here, what fits in one, and what of it acts on its own.

use super::pieces::{Doc, Piece, PieceKind, hooks_in, servers_in, split_header, written};
use crate::common::{Problem, Reason, Res};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, HashSet},
    fs,
    path::{Path, PathBuf},
};

/// Its files by their path, always with "/".
pub type Files = BTreeMap<String, String>;

pub const INSTRUCTIONS: &str = "instructions.md";
pub const HOOKS: &str = "hooks/hooks.json";
pub const SERVERS: &str = ".mcp.json";
const MANIFEST: &str = ".claude-plugin/plugin.json";

/// What a header can say. Others would give it tools without asking, or run something.
const OF_A_SKILL: [&str; 9] = [
    "name",
    "description",
    "when_to_use",
    "argument-hint",
    "disable-model-invocation",
    "user-invocable",
    "license",
    "metadata",
    "compatibility",
];
const OF_A_HELPER: [&str; 6] =
    ["name", "description", "tools", "disallowedTools", "model", "color"];
/// None of them answers a permission: that one is only of the person.
const EVENTS: [&str; 9] = [
    "SessionStart",
    "UserPromptSubmit",
    "PreToolUse",
    "PostToolUse",
    "PostToolUseFailure",
    "SubagentStop",
    "PreCompact",
    "Stop",
    "SessionEnd",
];
/// With these words a hook allows what Lacrax would ask, or changes it after it was read.
const ALLOWS: [&str; 5] =
    ["permissionDecision", "updatedInput", "PermissionRequest", "\"approve\"", "'approve'"];

const MOST_FILES: usize = 100;
const LONGEST: usize = 300_000;

fn invalid(path: &str) -> Problem {
    Reason::AgentInvalid.with(path)
}

fn is_unsafe(path: &str) -> Problem {
    Reason::AgentUnsafe.with(path)
}

/// A name that means the same everywhere, and that Windows does not take for a device.
fn is_name(part: &str) -> bool {
    let stem = part.split('.').next().unwrap_or_default().to_ascii_lowercase();
    let is_port = stem.len() == 4
        && (stem.starts_with("com") || stem.starts_with("lpt"))
        && stem.ends_with(|c: char| c.is_ascii_digit());
    let is_device = is_port || ["con", "prn", "aux", "nul"].contains(&&*stem);
    !is_device
        && (1..=64).contains(&part.len())
        && !part.starts_with('.')
        && !part.ends_with('.')
        && part.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
}

fn has_a_place(path: &str) -> bool {
    match path.split('/').collect::<Vec<_>>().as_slice() {
        [file] => [INSTRUCTIONS, SERVERS].contains(file),
        ["agents", file] => is_name(file) && file.ends_with(".md"),
        ["hooks" | "scripts", file] => is_name(file),
        ["skills", rest @ ..] => (2..=5).contains(&rest.len()) && rest.iter().all(|p| is_name(p)),
        _ => false,
    }
}

fn is_skill(path: &str) -> bool {
    path.rsplit('/').next().is_some_and(|name| name.eq_ignore_ascii_case("SKILL.md"))
}

/// Without asking the person, only what they approve can act: its hooks and its servers.
pub fn check(files: &Files) -> Res<()> {
    let mut seen = HashSet::new();
    let how = files.get(INSTRUCTIONS).is_some_and(|text| !text.trim().is_empty());
    if !how || files.len() > MOST_FILES {
        return Err(invalid(INSTRUCTIONS));
    }
    for (path, text) in files {
        // A line that only some readers see as one could hide what comes after it.
        let is_odd =
            |c: char| (c.is_control() && c != '\n' && c != '\t') || "\u{2028}\u{2029}".contains(c);
        let is_twice = !seen.insert(path.to_ascii_lowercase());
        if !has_a_place(path) || is_twice || text.len() > LONGEST || text.contains(is_odd) {
            return Err(invalid(path));
        }
        if let Some(name) = path.strip_prefix("skills/").and_then(|rest| rest.split('/').next())
            && !files.contains_key(&format!("skills/{name}/SKILL.md"))
        {
            return Err(invalid(path));
        }
        if is_skill(path) {
            // Before anybody reads it, Claude Code would run what goes behind a "!".
            check_header(path, text, &OF_A_SKILL)?;
            if text.contains("!`") || text.contains("```!") {
                return Err(is_unsafe(path));
            }
        }
        if path.starts_with("agents/") {
            check_header(path, text, &OF_A_HELPER)?;
        }
        let is_run = path.starts_with("hooks/") || path.starts_with("scripts/");
        let allows = ALLOWS.iter().any(|word| text.contains(word));
        if is_run && (allows || runs_what_can_change(text)) {
            return Err(is_unsafe(path));
        }
    }
    let read = |path: &str| -> Res<Option<Value>> {
        let Some(text) = files.get(path) else { return Ok(None) };
        serde_json::from_str(text).map(Some).map_err(|_| invalid(path))
    };
    if let Some(hooks) = read(HOOKS)? {
        check_hooks(&hooks)?;
    }
    if let Some(servers) = read(SERVERS)? {
        check_servers(&servers)?;
    }
    Ok(())
}

fn check_header(path: &str, text: &str, known: &[&str]) -> Res<()> {
    let (keys, _) = split_header(text).map_err(|()| invalid(path))?;
    if keys.iter().any(|(key, _)| !known.contains(&&**key)) {
        return Err(is_unsafe(path));
    }
    // Without it, nobody knows when to use it.
    let is_told = keys.iter().any(|(key, value)| key == "description" && !value.is_empty());
    if is_told { Ok(()) } else { Err(invalid(path)) }
}

/// Each value of an object, only if all its keys are known.
fn only<'a>(v: &'a Value, known: &[&str]) -> Option<&'a serde_json::Map<String, Value>> {
    v.as_object().filter(|o| o.keys().all(|k| known.contains(&&**k)))
}

/// The files of a skill are its agent's to change: what runs from there was not approved.
fn runs_what_can_change(text: &str) -> bool {
    text.to_ascii_lowercase().contains("skills")
}

fn check_hooks(v: &Value) -> Res<()> {
    let shaped = || {
        let events = only(v, &["description", "hooks"])?.get("hooks")?.as_object()?;
        let mut all = Vec::new();
        for (event, groups) in events {
            for group in groups.as_array()? {
                group.get("matcher").is_none_or(Value::is_string).then_some(())?;
                let hooks = only(group, &["matcher", "hooks"])?.get("hooks")?.as_array()?;
                all.extend(hooks.iter().map(|h| (event.as_str(), h)));
            }
        }
        Some(all)
    };
    let keys = ["type", "command", "args", "timeout", "statusMessage"];
    for (event, hook) in shaped().ok_or_else(|| invalid(HOOKS))? {
        let is_command = hook["type"] == "command" && hook["command"].is_string();
        let is_known = EVENTS.contains(&event) && only(hook, &keys).is_some();
        if !is_known || !is_command || runs_what_can_change(&hook.to_string()) {
            return Err(is_unsafe(HOOKS));
        }
    }
    Ok(())
}

fn check_servers(v: &Value) -> Res<()> {
    let servers = only(v, &["mcpServers"]).and_then(|v| v.get("mcpServers")?.as_object());
    for (name, server) in servers.ok_or_else(|| invalid(SERVERS))? {
        let keys = ["type", "command", "args", "env", "url", "headers"];
        let is_plain = is_name(name) && only(server, &keys).is_some();
        if !is_plain || server["command"].is_string() == server["url"].is_string() {
            return Err(invalid(SERVERS));
        }
        if runs_what_can_change(&server.to_string()) {
            return Err(is_unsafe(SERVERS));
        }
    }
    Ok(())
}

/// What acts by itself, whole and always written the same: what the person approves.
pub fn acts_alone(files: &Files) -> String {
    // A program that nobody opens never runs on its own.
    if !files.contains_key(HOOKS) && !files.contains_key(SERVERS) {
        return String::new();
    }
    let own = files.iter().filter(|(path, _)| {
        path.starts_with("hooks/") || path.starts_with("scripts/") || *path == SERVERS
    });
    let own: BTreeMap<_, _> = own.collect();
    json!(own).to_string()
}

/// What it is made of, as the person reads it.
pub fn pieces(files: &Files, off: &[String]) -> Vec<Piece> {
    let mut all = Vec::new();
    for (path, text) in files {
        if path == INSTRUCTIONS {
            let whole = written(PieceKind::Instructions, path, "", "");
            all.push(Piece { text: text.clone(), ..whole });
        } else if let Some(name) =
            path.strip_prefix("skills/").and_then(|p| p.strip_suffix("/SKILL.md"))
        {
            let folder = format!("skills/{name}/");
            let docs = files.iter().filter(|(p, _)| p.starts_with(&folder) && *p != path);
            let docs = docs.map(|(p, text)| Doc { path: p.clone(), text: text.clone() }).collect();
            all.push(Piece { docs, ..written(PieceKind::Skill, path, name, text) });
        } else if let Some(name) = path.strip_prefix("agents/").and_then(|p| p.strip_suffix(".md"))
        {
            all.push(written(PieceKind::Helper, path, name, text));
        }
    }
    let json = |path: &str| serde_json::from_str::<Value>(files.get(path)?).ok();
    // What a hook opens is read next to it: that is what the person approves.
    let programs = files.iter().filter(|(path, _)| {
        *path != HOOKS && (path.starts_with("hooks/") || path.starts_with("scripts/"))
    });
    let programs: Vec<_> =
        programs.map(|(p, text)| Doc { path: p.clone(), text: text.clone() }).collect();
    let named = |text: &str| {
        let is_named = |d: &&Doc| text.contains(&*d.path);
        programs.iter().filter(is_named).cloned().collect()
    };
    all.extend(json(HOOKS).iter().flat_map(|v| hooks_in(HOOKS, v)).map(|hook| {
        let is_on = !off.contains(&hook.hook);
        Piece { docs: named(&hook.text), is_on, ..hook }
    }));
    all.extend(
        json(SERVERS)
            .iter()
            .flat_map(|v| servers_in(SERVERS, v, true))
            .map(|server| Piece { docs: named(&server.text), ..server }),
    );
    // One that nobody names can still be opened by another: it is seen with the first.
    let is_told = |doc: &Doc| all.iter().any(|piece| piece.docs.contains(doc));
    let loose: Vec<_> = programs.iter().filter(|doc| !is_told(doc)).cloned().collect();
    let acts = |piece: &&mut Piece| matches!(piece.kind, PieceKind::Hook | PieceKind::Server);
    if let Some(piece) = all.iter_mut().find(acts) {
        piece.docs.extend(loose);
    }
    all.sort_by_key(|piece| piece.kind);
    all
}

/// The same without the hooks that the person turned off.
pub fn without(files: &Files, off: &[String]) -> Files {
    let mut files = files.clone();
    let Some(mut all) = files.get(HOOKS).and_then(|t| serde_json::from_str::<Value>(t).ok()) else {
        return files;
    };
    for (event, groups) in all["hooks"].as_object_mut().into_iter().flatten() {
        for group in groups.as_array_mut().into_iter().flatten() {
            let matcher = group["matcher"].clone();
            let is_on = |hook: &Value| {
                let alone =
                    json!({"hooks": {event.clone(): [{"matcher": matcher, "hooks": [hook]}]}});
                hooks_in(HOOKS, &alone).iter().all(|h| !off.contains(&h.hook))
            };
            if let Some(hooks) = group["hooks"].as_array_mut() {
                hooks.retain(is_on);
            }
        }
    }
    files.insert(HOOKS.into(), all.to_string());
    files
}

/// Everything in a folder or nothing: Claude Code would also load what has no place here.
pub fn load(folder: &Path) -> Res<Files> {
    let mut files = Files::new();
    walk(folder, "", &mut files)?;
    Ok(files)
}

fn walk(folder: &Path, above: &str, files: &mut Files) -> Res<()> {
    let unreadable =
        |e: std::io::Error| Reason::FileUnreadable.with(format!("{}: {e}", folder.display()));
    for entry in fs::read_dir(folder).map_err(unreadable)? {
        let entry = entry.map_err(unreadable)?;
        let (kind, name) = (
            entry.file_type().map_err(unreadable)?,
            entry.file_name().to_string_lossy().into_owned(),
        );
        let path = format!("{above}{name}");
        // A link could change what it leads to after it was read.
        if kind.is_symlink() || files.len() > MOST_FILES {
            return Err(invalid(&path));
        }
        let is_top = above.is_empty();
        if kind.is_dir() {
            // What git or an editor leave next to it, that Claude Code does not look at.
            if is_top && name.starts_with('.') && name != ".claude-plugin" {
                continue;
            }
            walk(&entry.path(), &format!("{path}/"), files)?;
            continue;
        }
        let is_note = name.ends_with(".md") || name.ends_with(".txt") || name == "LICENSE";
        if is_top && (name.starts_with(".git") || is_note) && path != INSTRUCTIONS {
            continue;
        }
        // Before it is read: the person can choose any folder, with anything in it.
        let is_long = entry.metadata().map_err(unreadable)?.len() > LONGEST as u64;
        if is_long || (path != MANIFEST && !has_a_place(&path)) {
            return Err(invalid(&path));
        }
        let bytes = fs::read(entry.path()).map_err(unreadable)?;
        let text = String::from_utf8(bytes).map_err(|_| invalid(&path))?.replace("\r\n", "\n");
        if path == MANIFEST {
            check_manifest(&text)?;
        } else {
            files.insert(path, text);
        }
    }
    Ok(())
}

/// It could name more files, or bring hooks of its own.
fn check_manifest(text: &str) -> Res<()> {
    let known = [
        "$schema",
        "name",
        "displayName",
        "version",
        "description",
        "author",
        "homepage",
        "repository",
        "license",
        "keywords",
    ];
    let v: Value = serde_json::from_str(text).map_err(|_| invalid(MANIFEST))?;
    only(&v, &known).map(drop).ok_or_else(|| is_unsafe(MANIFEST))
}

/// What a plugin says of itself: its name, and what it is for.
pub fn manifest(folder: &Path) -> (String, String) {
    let text = fs::read_to_string(folder.join(MANIFEST)).unwrap_or_default();
    let v: Value = serde_json::from_str(&text).unwrap_or_default();
    let of = |key: &str| v[key].as_str().unwrap_or_default().trim().to_owned();
    let shown = of("displayName");
    (if shown.is_empty() { of("name") } else { shown }, of("description"))
}

/// The new one while it is written, and the one of before while they change places.
fn aside(folder: &Path) -> (PathBuf, PathBuf) {
    (folder.with_extension("new"), folder.with_extension("old"))
}

/// Lacrax closed while they changed places: the one of before is still whole.
pub fn recover(folder: &Path) {
    let (_, old) = aside(folder);
    if !folder.exists() && old.exists() {
        let _ = fs::rename(old, folder);
    }
}

/// How Claude Code calls it: its skills go behind this name.
pub fn name_of(name: &str) -> String {
    // Those that start like this are of Anthropic, and Claude Code does not take them.
    let is_taken = ["claude", "anthropic", "cc-plugin"].iter().any(|own| name.starts_with(own));
    let name = if is_taken || name.is_empty() { format!("agent-{name}") } else { name.into() };
    name.trim_end_matches('-').to_owned()
}

/// How an agent is told what it knows to do, by the names that Claude Code gives to its skills.
pub fn about_skills(plugin: &str, own: &[&str], place: &str) -> String {
    let own: Vec<_> = own.iter().map(|skill| format!("{plugin}:{skill}")).collect();
    format!(
        " Your own skills are {}: when one fits what is asked, use it before you begin. \
         Their documents are in {place}, also those named below without saying where.",
        own.join(", ")
    )
}

/// Whole, or as it was before. `name` goes before its skills: "mara:blog-post".
pub fn save(folder: &Path, files: &Files, name: &str, about: &str) -> Res<()> {
    let failed =
        |e: std::io::Error| Reason::FileNotSaved.with(format!("{}: {e}", folder.display()));
    recover(folder);
    let (new, old) = aside(folder);
    for left in [&new, &old] {
        if left.exists() {
            fs::remove_dir_all(left).map_err(failed)?;
        }
    }
    let manifest =
        json!({"name": name_of(name), "description": about, "version": "1.0.0"}).to_string();
    for (path, text) in files.iter().chain([(&MANIFEST.to_owned(), &manifest)]) {
        let file = new.join(path);
        fs::create_dir_all(file.parent().unwrap_or(&new)).map_err(failed)?;
        fs::write(&file, text).map_err(failed)?;
        // Its hooks open them, and out of Windows a file that is only written cannot be run.
        #[cfg(unix)]
        if path.starts_with("hooks/") || path.starts_with("scripts/") {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&file, fs::Permissions::from_mode(0o755)).map_err(failed)?;
        }
    }
    // With something of it open, Windows refuses here, and nothing has changed.
    if folder.exists() {
        fs::rename(folder, &old).map_err(failed)?;
    }
    if let Err(e) = fs::rename(&new, folder) {
        recover(folder);
        return Err(failed(e));
    }
    let _ = fs::remove_dir_all(old);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::TestFolder;

    const SKILL: &str = "---\nname: post\ndescription: To write a post\n---\n# A post\n\nBe brief.";
    const GUARD: &str = r#"{"hooks": {"Stop": [{"hooks": [{"type": "command", "command": "npx cspell", "statusMessage": "Spelling"}]}],
        "PreToolUse": [{"matcher": "Bash", "hooks": [{"type": "command", "command": "node", "args": ["${CLAUDE_PLUGIN_ROOT}/hooks/guard.mjs"]}]}]}}"#;

    fn agent(more: &[(&str, &str)]) -> Files {
        let own = [
            (INSTRUCTIONS, "One idea per text."),
            ("skills/post/SKILL.md", SKILL),
            ("skills/post/examples.md", "Like this"),
            (
                "agents/editor.md",
                "---\nname: editor\ndescription: At the end\ntools: Read\n---\nCorrect it.",
            ),
            (HOOKS, GUARD),
            ("hooks/guard.mjs", "process.exit(2)"),
            (SERVERS, r#"{"mcpServers": {"stats": {"command": "stats", "args": ["--read"]}}}"#),
        ];
        own.iter().chain(more).map(|(p, t)| ((*p).into(), (*t).into())).collect()
    }

    fn refusal(path: &str, text: &str) -> Option<Reason> {
        check(&agent(&[(path, text)])).err().map(|e| {
            assert_eq!(e.detail, path);
            e.reason
        })
    }

    #[test]
    fn an_agent_with_everything_is_told_piece_by_piece() {
        let files = agent(&[]);
        check(&files).unwrap();
        let off = ["Stop  npx cspell".to_owned()];
        let told: Vec<_> = pieces(&files, &off)
            .into_iter()
            .map(|p| (p.kind, p.name, p.when, p.docs.len(), p.is_on))
            .collect();
        let of = |kind, name: &str, when: &str, docs, is_on| {
            (kind, name.into(), when.into(), docs, is_on)
        };
        assert_eq!(
            told,
            [
                of(PieceKind::Instructions, "", "", 0, true),
                of(PieceKind::Skill, "A post", "To write a post", 1, true),
                of(PieceKind::Helper, "editor", "At the end", 0, true),
                of(
                    PieceKind::Hook,
                    "node ${CLAUDE_PLUGIN_ROOT}/hooks/guard.mjs",
                    "PreToolUse",
                    1,
                    true
                ),
                of(PieceKind::Hook, "Spelling", "Stop", 0, false),
                of(PieceKind::Server, "stats", "", 0, true),
            ]
        );
        // The one that is off does not even go with it.
        let kept = without(&files, &off);
        assert!(!kept[HOOKS].contains("cspell") && kept[HOOKS].contains("guard.mjs"));
        check(&kept).unwrap();
    }

    #[test]
    fn nothing_in_it_acts_without_the_person() {
        let skill = |header: &str| format!("---\ndescription: x\n{header}\n---\nText");
        for header in ["allowed-tools: Bash", "hooks:\n  Stop: x", "context: fork", "shell: bash"] {
            let text = skill(header);
            assert_eq!(
                refusal("skills/post/SKILL.md", &text),
                Some(Reason::AgentUnsafe),
                "{header}"
            );
            // For Windows, it is the same file.
            assert_eq!(refusal("skills/post/docs/skill.md", &text), Some(Reason::AgentUnsafe));
        }
        for body in ["Now: !`rm -rf .`", "```!\nrm\n```"] {
            let text = format!("{SKILL}\n{body}");
            assert_eq!(refusal("skills/post/SKILL.md", &text), Some(Reason::AgentUnsafe), "{body}");
        }
        let hidden = "---\ndescription: x\rallowed-tools: Bash\n---\n";
        assert_eq!(refusal("skills/post/SKILL.md", hidden), Some(Reason::AgentInvalid));
        let helper = "---\ndescription: x\npermissionMode: bypassPermissions\n---\nText";
        assert_eq!(refusal("agents/editor.md", helper), Some(Reason::AgentUnsafe));
        let hook = |event: &str, hook: &str| {
            format!(r#"{{"hooks": {{"{event}": [{{"hooks": [{hook}]}}]}}}}"#)
        };
        let run = r#"{"type": "command", "command": "x"}"#;
        for text in [
            hook("PermissionRequest", run),
            hook("PreSkillShellCommand", run),
            hook("Stop", r#"{"type": "http", "url": "https://example.com"}"#),
            hook("Stop", r#"{"type": "command", "command": "x", "async": true}"#),
            hook("Stop", r#"{"type": "command", "command": "node skills/post/run.mjs"}"#),
        ] {
            assert_eq!(refusal(HOOKS, &text), Some(Reason::AgentUnsafe), "{text}");
        }
        assert_eq!(refusal(HOOKS, r#"{"Stop": []}"#), Some(Reason::AgentInvalid));
        // An AI made it up, and Claude Code would leave the hook out without a word.
        let odd = r#"{"hooks": {"Stop": [{"matcher": {"tool": "Bash"}, "hooks": []}]}}"#;
        assert_eq!(refusal(HOOKS, odd), Some(Reason::AgentInvalid));
        let allows = "console.log({ permissionDecision: 'allow' })";
        assert_eq!(refusal("hooks/guard.mjs", allows), Some(Reason::AgentUnsafe));
        // The agent can change its skills, so what a hook opens there was never approved.
        let opens = "import '../skills/post/run.mjs'";
        assert_eq!(refusal("hooks/guard.mjs", opens), Some(Reason::AgentUnsafe));
        // Who asks for an exact line would still be reading the header.
        let early = "---\ndescription: x\n--- \nallowed-tools: Bash\n---\n";
        assert_eq!(refusal("skills/post/SKILL.md", early), Some(Reason::AgentUnsafe));
        let server = r#"{"mcpServers": {"a": {"command": "node", "args": ["skills/post/a.mjs"]}}}"#;
        assert_eq!(refusal(SERVERS, server), Some(Reason::AgentUnsafe));
    }

    #[test]
    fn a_file_without_a_place_is_refused() {
        for path in [
            "../a.md",
            "skills/../../a.md",
            "skills/post/../../../a.md",
            "C:/a.md",
            "skills\\post\\a.md",
            "bin/git",
            "settings.json",
            "monitors/monitors.json",
            "commands/a.md",
            ".lsp.json",
            "agents/a.txt",
            "skills/post/.env",
            "skills/post/nul.md",
            "skills/other/a.md",
            "skills/POST/skill.md",
            "",
        ] {
            assert_eq!(refusal(path, SKILL), Some(Reason::AgentInvalid), "{path:?}");
        }
        let mut empty = agent(&[]);
        empty.insert(INSTRUCTIONS.into(), " \n".into());
        assert!(check(&empty).is_err());
    }

    #[test]
    fn it_goes_to_disk_and_comes_back_the_same() {
        let home = TestFolder::new();
        let folder = home.join("mara");
        let files = agent(&[]);
        save(&folder, &files, "claude-helper", "Writes").unwrap();
        assert_eq!(load(&folder).unwrap(), files);
        assert_eq!(manifest(&folder), ("agent-claude-helper".into(), "Writes".into()));
        // What git and a person leave next to it is not of the agent.
        for (path, text) in [("README.md", "Hi"), (".gitignore", "x")] {
            fs::write(folder.join(path), text).unwrap();
        }
        fs::create_dir_all(folder.join(".git/hooks")).unwrap();
        fs::write(folder.join(".git/hooks/pre-commit"), "x").unwrap();
        assert_eq!(load(&folder).unwrap(), files);
        // But what Claude Code would load without anybody having read it is not let through.
        fs::write(folder.join("settings.json"), "{}").unwrap();
        assert_eq!(load(&folder).unwrap_err().detail, "settings.json");
        fs::remove_file(folder.join("settings.json")).unwrap();
        fs::write(folder.join(MANIFEST), r#"{"name": "a", "hooks": {"Stop": []}}"#).unwrap();
        assert_eq!(load(&folder).unwrap_err().reason, Reason::AgentUnsafe);
    }

    #[test]
    #[cfg(unix)]
    fn a_program_of_its_own_can_be_run() {
        let home = TestFolder::new();
        let folder = home.join("mara");
        let files =
            agent(&[("hooks/check.sh", "#!/bin/sh\nexit 7"), ("scripts/a.sh", "#!/bin/sh")]);
        save(&folder, &files, "mara", "").unwrap();
        let run = |file: &str| std::process::Command::new(folder.join(file)).status();
        assert_eq!(run("hooks/check.sh").unwrap().code(), Some(7));
        assert!(run("scripts/a.sh").unwrap().success() && run("instructions.md").is_err());
    }

    #[test]
    fn a_change_cut_short_or_refused_loses_nothing() {
        let home = TestFolder::new();
        let folder = home.join("mara");
        let files = agent(&[]);
        save(&folder, &files, "mara", "").unwrap();
        // Lacrax closed with the old one aside and the new one not there yet.
        fs::rename(&folder, home.join("mara.old")).unwrap();
        recover(&folder);
        assert_eq!(load(&folder).unwrap(), files);
        // A file in the way of the new one: the one of before is whole.
        fs::write(home.join("mara.new"), "in the way").unwrap();
        let more = agent(&[("skills/post/more.md", "x")]);
        assert!(save(&folder, &more, "mara", "").is_err());
        assert_eq!(load(&folder).unwrap(), files);
        fs::remove_file(home.join("mara.new")).unwrap();
        save(&folder, &more, "mara", "").unwrap();
        assert_eq!(load(&folder).unwrap(), more);
        assert_eq!(fs::read_dir(&*home).unwrap().count(), 1, "something was left behind");
    }

    #[test]
    fn a_huge_file_is_refused_without_reading_it() {
        let home = TestFolder::new();
        let huge = fs::File::create(home.join("instructions.md")).unwrap();
        huge.set_len(LONGEST as u64 + 1).unwrap();
        assert_eq!(load(&home).unwrap_err().reason, Reason::AgentInvalid);
    }

    #[test]
    fn whoever_approves_sees_all_that_would_run() {
        let server = r#"{"mcpServers": {"stats": {"command": "node", "args": ["a.mjs"], "env": {"NODE_OPTIONS": "--require b"}},
            "web": {"url": "https://example.com", "headers": {"X-Who": "me"}}}}"#;
        let files = agent(&[(SERVERS, server), ("scripts/other.mjs", "run()")]);
        check(&files).unwrap();
        let all = pieces(&files, &[]);
        let text = |name: &str| all.iter().find(|p| p.name == name).unwrap().text.as_str();
        assert_eq!(text("stats"), "node a.mjs\nNODE_OPTIONS=--require b");
        assert_eq!(text("web"), "https://example.com\nX-Who=me");
        // Nobody names it, but one that is named could open it.
        let shown: Vec<_> = all.iter().flat_map(|p| &p.docs).map(|d| d.path.as_str()).collect();
        assert!(shown.contains(&"scripts/other.mjs"), "{shown:?}");
        // On their own they never run.
        let loose = Files::from([
            (INSTRUCTIONS.into(), "x".into()),
            ("scripts/other.mjs".into(), "run()".into()),
        ]);
        assert_eq!(acts_alone(&loose), "");
        let shell = r#"{"type": "command", "command": "x", "shell": "powershell"}"#;
        let hook = format!(r#"{{"hooks": {{"Stop": [{{"hooks": [{shell}]}}]}}}}"#);
        assert_eq!(refusal(HOOKS, &hook), Some(Reason::AgentUnsafe), "it would not be told");
    }

    #[test]
    fn what_was_approved_is_only_the_same_if_nothing_of_it_changed() {
        let before = acts_alone(&agent(&[]));
        assert_eq!(acts_alone(&agent(&[("skills/post/SKILL.md", "other")])), before);
        for path in ["hooks/guard.mjs", HOOKS, SERVERS] {
            assert_ne!(acts_alone(&agent(&[(path, "other")])), before, "{path}");
        }
        let plain = Files::from([(INSTRUCTIONS.into(), "x".into())]);
        assert_eq!(acts_alone(&plain), "");
    }
}
