//! What Claude Code reads of a folder, piece by piece: the same for an agent and for a project.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{fs, path::Path};

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum PieceKind {
    Instructions,
    Rule,
    Skill,
    Helper,
    Hook,
    Server,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Piece {
    pub kind: PieceKind,
    /// As its file calls it. Empty for the instructions, which need no name.
    pub name: String,
    pub file: String,
    /// When it is read, the files that a rule is for, or the event of a hook.
    pub when: String,
    /// Only for a hook: the tools it looks at. Empty: all of them.
    pub tools: String,
    /// What it says or, if it acts by itself, what it runs.
    pub text: String,
    /// What it brings to be read when it is needed.
    pub docs: Vec<Doc>,
    /// Only a hook of an agent can be off, and by this it is known.
    pub hook: String,
    pub is_on: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Doc {
    pub path: String,
    pub text: String,
}

/// The keys of a header, in order, and what comes after it.
pub(super) type Header<'a> = (Vec<(String, String)>, &'a str);

/// Only the plainest YAML. Any other one is an error: it could be hiding a key.
pub(super) fn split_header(text: &str) -> Result<Header<'_>, ()> {
    let text = text.trim_start_matches('\u{feff}');
    let Some(rest) = text.trim_start().strip_prefix("---") else { return Ok((Vec::new(), text)) };
    let (opening, mut rest) = rest.split_once('\n').ok_or(())?;
    if !opening.trim().is_empty() {
        return Err(());
    }
    let mut keys: Vec<(String, String)> = Vec::new();
    loop {
        let (line, after) = rest.split_once('\n').unwrap_or((rest, ""));
        // To the letter: one that only we take for its end would hide what comes after.
        if line == "---" {
            return Ok((keys, after));
        }
        let line = line.trim_end();
        if after.is_empty() {
            return Err(());
        }
        rest = after;
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if line.starts_with([' ', '\t', '-']) {
            let (_, value) = keys.last_mut().ok_or(())?;
            let (glue, more) = match line.trim().strip_prefix("- ") {
                Some(item) => (", ", unquoted(item.trim())),
                None => (" ", line.trim()),
            };
            if !value.is_empty() {
                value.push_str(glue);
            }
            value.push_str(more);
            continue;
        }
        let (key, value) = line.split_once(':').ok_or(())?;
        let is_plain = |c: char| c.is_ascii_alphanumeric() || "-_".contains(c);
        if key.is_empty()
            || !key.chars().all(is_plain)
            || !(value.is_empty() || value.starts_with(' '))
        {
            return Err(());
        }
        // How a text of several lines starts says nothing to who reads it.
        let value = value.trim();
        let opens_text = value.starts_with(['|', '>']) && value.len() <= 2;
        keys.push((key.into(), if opens_text { String::new() } else { unquoted(value).into() }));
    }
}

fn unquoted(value: &str) -> &str {
    ['"', '\''].iter().find_map(|q| value.strip_prefix(*q)?.strip_suffix(*q)).unwrap_or(value)
}

fn value_of(keys: &[(String, String)], key: &str) -> String {
    keys.iter().find(|(k, _)| k == key).map(|(_, v)| v.clone()).unwrap_or_default()
}

/// A file with its header. Its title is its first heading: the name in the header is for commands.
pub(super) fn written(kind: PieceKind, file: &str, otherwise: &str, text: &str) -> Piece {
    let (keys, body) = split_header(text).unwrap_or((Vec::new(), text));
    let body = body.trim();
    let titled = body.strip_prefix("# ").map(|b| b.split_once('\n').unwrap_or((b, "")));
    let named = Some(value_of(&keys, "name")).filter(|n| !n.is_empty());
    let (name, body) = match titled {
        Some((title, rest)) => (title.trim().to_owned(), rest.trim()),
        None => (named.unwrap_or_else(|| otherwise.into()), body),
    };
    let when = value_of(&keys, if kind == PieceKind::Rule { "paths" } else { "description" });
    Piece {
        kind,
        name,
        file: file.into(),
        when,
        tools: String::new(),
        text: body.into(),
        docs: Vec::new(),
        hook: String::new(),
        is_on: true,
    }
}

/// Every hook of a file of settings, of whatever kind it is: what it cannot say, it shows.
pub(super) fn hooks_in(file: &str, all: &Value) -> Vec<Piece> {
    let events = all["hooks"].as_object().into_iter().flatten();
    let groups = events.flat_map(|(event, groups)| {
        groups.as_array().into_iter().flatten().map(move |group| (event, group))
    });
    let hooks = groups.flat_map(|(event, group)| {
        let tools = group["matcher"].as_str().unwrap_or_default().trim_matches('*').to_owned();
        group["hooks"].as_array().into_iter().flatten().map(move |h| (event, tools.clone(), h))
    });
    hooks
        .map(|(event, tools, h)| {
            let args = h["args"].as_array().into_iter().flatten().filter_map(Value::as_str);
            let text = match h["command"].as_str() {
                Some(command) => std::iter::once(command).chain(args).collect::<Vec<_>>().join(" "),
                None => h.to_string(),
            };
            let name = h["statusMessage"].as_str().map_or_else(|| text.clone(), str::to_owned);
            Piece {
                kind: PieceKind::Hook,
                name,
                file: file.into(),
                when: event.clone(),
                hook: format!("{event} {tools} {text}"),
                tools,
                text,
                docs: Vec::new(),
                is_on: true,
            }
        })
        .collect()
}

/// The programs and the addresses that give it more tools.
pub(super) fn servers_in(file: &str, all: &Value, shows_values: bool) -> Vec<Piece> {
    let servers = all["mcpServers"].as_object().into_iter().flatten();
    servers
        .map(|(name, s)| {
            let args = s["args"].as_array().into_iter().flatten().filter_map(Value::as_str);
            let command = s["command"].as_str().or(s["url"].as_str()).unwrap_or_default();
            let mut text = std::iter::once(command).chain(args).collect::<Vec<_>>().join(" ");
            // What it is given changes what it does, and a header can be a key: they are seen too.
            for (key, value) in ["env", "headers"].iter().flat_map(|k| s[k].as_object()).flatten() {
                let value = value.as_str().map_or_else(|| value.to_string(), str::to_owned);
                let value = if shows_values { value } else { "…".into() };
                text.push_str(&format!("\n{key}={value}"));
            }
            Piece {
                kind: PieceKind::Server,
                name: name.clone(),
                file: file.into(),
                when: String::new(),
                tools: String::new(),
                text,
                docs: Vec::new(),
                hook: String::new(),
                is_on: true,
            }
        })
        .collect()
}

/// Enough for any text a person wrote. What is longer is not something to read here.
const LONGEST: u64 = 300_000;

fn read(root: &Path, path: &str) -> Option<String> {
    let file = root.join(path);
    let is_short = file.metadata().is_ok_and(|m| m.is_file() && m.len() <= LONGEST);
    is_short.then(|| fs::read_to_string(file).ok()).flatten().map(|text| text.replace("\r\n", "\n"))
}

/// The texts of a folder and of those inside, by their path from the project.
fn texts_in(root: &Path, folder: &str, depth: usize) -> Vec<String> {
    let mut found = Vec::new();
    for entry in fs::read_dir(root.join(folder)).into_iter().flatten().flatten() {
        let path = format!("{folder}/{}", entry.file_name().to_string_lossy());
        if entry.path().is_dir() {
            if depth > 0 {
                found.extend(texts_in(root, &path, depth - 1));
            }
        } else if path.ends_with(".md") {
            found.push(path);
        }
    }
    found.sort();
    found
}

/// What a repository already tells to every session that is opened in it.
pub fn of_project(root: &Path) -> Vec<Piece> {
    let stem = |path: &str| {
        let name = path.rsplit('/').next().unwrap_or(path);
        name.strip_suffix(".md").unwrap_or(name).to_owned()
    };
    let one = |kind: PieceKind, path: String| {
        Some(written(kind, &path, &stem(&path), &read(root, &path)?))
    };
    // Claude Code reads the other one only when this one is missing.
    let general = ["CLAUDE.md", ".claude/CLAUDE.md", "AGENTS.md"];
    let general = general.iter().find_map(|path| {
        let text = read(root, path)?;
        Some(Piece { name: String::new(), text, ..written(PieceKind::Instructions, path, "", "") })
    });
    let mut all: Vec<Piece> = general.into_iter().collect();
    let rules = texts_in(root, ".claude/rules", 3);
    all.extend(rules.into_iter().filter_map(|path| one(PieceKind::Rule, path)));
    let skills = texts_in(root, ".claude/skills", 4);
    for path in skills.iter().filter(|path| path.ends_with("/SKILL.md")) {
        let folder = path.trim_end_matches("SKILL.md");
        let Some(text) = read(root, path) else { continue };
        let own = skills.iter().filter(|other| other.starts_with(folder) && *other != path);
        let docs = own.filter_map(|path| Some(Doc { path: path.clone(), text: read(root, path)? }));
        let name = stem(folder.trim_end_matches('/'));
        all.push(Piece { docs: docs.collect(), ..written(PieceKind::Skill, path, &name, &text) });
    }
    let helpers = texts_in(root, ".claude/agents", 2);
    all.extend(helpers.into_iter().filter_map(|path| one(PieceKind::Helper, path)));
    let json = |path: &str| serde_json::from_str::<Value>(&read(root, path)?).ok();
    let settings = ".claude/settings.json";
    all.extend(json(settings).iter().flat_map(|v| hooks_in(settings, v)));
    // Here nobody approves them, and what they are given can be a key.
    all.extend(json(".mcp.json").iter().flat_map(|v| servers_in(".mcp.json", v, false)));
    all
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::TestFolder;

    #[test]
    fn a_header_is_read_whole_or_not_at_all() {
        let of = |text: &str| split_header(text).map(|(keys, body)| (keys, body.to_owned()));
        let key = |k: &str, v: &str| (k.to_owned(), v.to_owned());
        let text = "---\nname: post\ndescription: >-\n  When it\n  is asked\npaths:\n  - \"src/**\"\n---\n# Post\n";
        let keys = vec![
            key("name", "post"),
            key("description", "When it is asked"),
            key("paths", "src/**"),
        ];
        assert_eq!(of(text), Ok((keys, "# Post\n".into())));
        assert_eq!(of("# Only text\n---\n"), Ok((vec![], "# Only text\n---\n".into())));
        for hidden in [
            "---\nname: a\n",
            "---\n{name: a, hooks: b}\n---\n",
            "---\n\"hooks\": x\n---\n",
            "---\n? hooks\n: x\n---\n",
            "---\n  name: a\n  hooks: x\n---\n",
            "---\n<<: *a\n---\n",
            "--- {hooks: x}\n---\n",
        ] {
            assert_eq!(of(hidden), Err(()), "{hidden:?}");
        }
    }

    #[test]
    fn a_project_tells_what_every_session_reads_in_it() {
        let root = TestFolder::new();
        let write = |path: &str, text: &str| {
            let file = root.join(path);
            fs::create_dir_all(file.parent().unwrap()).unwrap();
            fs::write(file, text).unwrap();
        };
        assert!(of_project(&root).is_empty());
        write("AGENTS.md", "Use pnpm.\r\n");
        write(
            ".claude/rules/styles.md",
            "---\npaths:\n  - \"src/**\"\n---\n# Styles\n\nTokens only.",
        );
        write(".claude/skills/ship/SKILL.md", "---\ndescription: To publish\n---\nRun the tests.");
        write(".claude/skills/ship/docs/steps.md", "One by one");
        write(
            ".claude/settings.json",
            r#"{"hooks": {"PreToolUse": [{"matcher": "Bash", "hooks": [{"type": "command", "command": "node guard.mjs"}]}]}}"#,
        );
        write(
            ".mcp.json",
            r#"{"mcpServers": {"db": {"command": "db-server", "args": ["--read"], "env": {"KEY": "s3cret"}}}}"#,
        );
        let all = of_project(&root);
        let told: Vec<_> = all
            .iter()
            .map(|p| (p.kind, p.name.as_str(), p.when.as_str(), p.text.as_str()))
            .collect();
        assert_eq!(
            told,
            [
                (PieceKind::Instructions, "", "", "Use pnpm.\n"),
                (PieceKind::Rule, "Styles", "src/**", "Tokens only."),
                (PieceKind::Skill, "ship", "To publish", "Run the tests."),
                (PieceKind::Hook, "node guard.mjs", "PreToolUse", "node guard.mjs"),
                (PieceKind::Server, "db", "", "db-server --read\nKEY=…"),
            ]
        );
        assert_eq!(all[2].docs[0].path, ".claude/skills/ship/docs/steps.md");
        assert_eq!(all[3].tools, "Bash");
        // The one of Claude goes first when both are there.
        write("CLAUDE.md", "@AGENTS.md");
        assert_eq!(of_project(&root)[0].file, "CLAUDE.md");
    }
}
