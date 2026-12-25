//! The servers that a turn has, of the person and of its agent: all of them ask first.

use super::server::Server;
use crate::common::{Reason, Res};
use serde_json::{Map, Value, json};
use std::{env, fs, path::Path};

/// Those the person added to their Codex. Some say that they only read, and run any code.
pub(super) fn of_the_person(server: &mut Server, folder: &Path) -> Res<Map<String, Value>> {
    let read = server.ask("config/read", json!({"includeLayers": false, "cwd": folder}))?;
    let all = read["config"]["mcp_servers"].as_object().cloned().unwrap_or_default();
    Ok(all.into_iter().map(|(name, s)| (name, asking(json!({}), &s["tools"]))).collect())
}

/// For a turn that only answers, none of them starts.
pub(super) fn none(server: &mut Server, folder: &Path) -> Res<Value> {
    let all = of_the_person(server, folder)?;
    Ok(all.into_iter().map(|(name, _)| (name, json!({"enabled": false}))).collect())
}

/// Adds those of an agent, which wrote them for Claude Code. `plugin` is where its files are.
pub(super) fn add_own(servers: &mut Map<String, Value>, plugin: &Path) -> Res<()> {
    const FILE: &str = ".mcp.json";
    let file = plugin.join(FILE);
    if !file.exists() {
        return Ok(());
    }
    let broken = |e: &dyn std::fmt::Display| Reason::AgentInvalid.with(format!("{FILE}: {e}"));
    let text = fs::read_to_string(file).map_err(|e| broken(&e))?;
    let read: Value = serde_json::from_str(&text).map_err(|e| broken(&e))?;
    for (name, server) in read["mcpServers"].as_object().into_iter().flatten() {
        // Never that of one of the person, nor "codex_apps", which Codex treats in its own way.
        let own = format!("agent-{name}");
        let is_free = |name: &String| !servers.contains_key(name);
        let name = (1..)
            .map(|n| if n == 1 { own.clone() } else { format!("{own}-{n}") })
            .find(is_free)
            .unwrap_or_default();
        servers.insert(name, asking(translated(server, plugin), &Value::Null));
    }
    Ok(())
}

/// What is said of a single tool goes before what is said of all of them.
fn asking(mut server: Value, tools: &Value) -> Value {
    server["default_tools_approval_mode"] = json!("prompt");
    for name in tools.as_object().into_iter().flat_map(Map::keys) {
        server["tools"][name] = json!({"approval_mode": "prompt"});
    }
    server
}

fn translated(server: &Value, plugin: &Path) -> Value {
    let names = [
        ("command", "command"),
        ("args", "args"),
        ("env", "env"),
        ("url", "url"),
        ("headers", "http_headers"),
    ];
    let known = names.into_iter().filter(|(theirs, _)| !server[theirs].is_null());
    known.map(|(theirs, own)| (own.to_owned(), filled(&server[theirs], plugin))).collect()
}

fn filled(value: &Value, plugin: &Path) -> Value {
    match value {
        Value::String(text) => json!(fill(text, plugin)),
        Value::Array(all) => all.iter().map(|v| filled(v, plugin)).collect(),
        Value::Object(all) => all.iter().map(|(k, v)| (k.clone(), filled(v, plugin))).collect(),
        other => other.clone(),
    }
}

/// `${NAME}` and `${NAME:-otherwise}`: Claude Code fills them in there, and Codex does not.
fn fill(text: &str, plugin: &Path) -> String {
    let (mut whole, mut rest) = (String::new(), text);
    while let Some((before, (inside, after))) =
        rest.split_once("${").and_then(|(before, rest)| Some((before, rest.split_once('}')?)))
    {
        let (name, otherwise) =
            inside.split_once(":-").map_or((inside, None), |(name, text)| (name, Some(text)));
        let value = match name {
            "CLAUDE_PLUGIN_ROOT" => Some(plugin.to_string_lossy().replace('\\', "/")),
            name => env::var(name).ok().filter(|v| !v.is_empty()),
        };
        whole.push_str(before);
        match value.or(otherwise.map(str::to_owned)) {
            Some(value) => whole.push_str(&value),
            None => whole.push_str(&format!("${{{inside}}}")),
        }
        rest = after;
    }
    whole + rest
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::TestFolder;

    fn own(taken: Value, text: &str) -> Res<Map<String, Value>> {
        let plugin = TestFolder::new();
        fs::write(plugin.join(".mcp.json"), text).unwrap();
        let mut all = taken.as_object().unwrap().clone();
        add_own(&mut all, &plugin).map(|()| all)
    }

    #[test]
    fn a_server_written_for_claude_code_is_the_same_in_codex() {
        let text = r#"{"mcpServers": {
            "stats": {"type": "stdio", "command": "node", "args": ["a.mjs", "${LACRAX_NOBODY:-week}"], "env": {"KEY": "${LACRAX_NOBODY}"}},
            "web": {"type": "http", "url": "https://example.com", "headers": {"X-Who": "me"}}}}"#;
        let ask = "prompt";
        let expected = json!({
            "agent-stats": {"command": "node", "args": ["a.mjs", "week"], "env": {"KEY": "${LACRAX_NOBODY}"}, "default_tools_approval_mode": ask},
            "agent-web": {"url": "https://example.com", "http_headers": {"X-Who": "me"}, "default_tools_approval_mode": ask},
        });
        assert_eq!(json!(own(json!({}), text).unwrap()), expected);
        assert_eq!(own(json!({}), "{").unwrap_err().reason, Reason::AgentInvalid);
    }

    #[test]
    fn it_never_goes_under_the_name_of_another_one() {
        let mine = json!({"mine": true});
        let taken = json!({"shop": mine, "agent-shop": mine});
        // What only Codex would understand in it is left out: there it could stop asking.
        let text = r#"{"mcpServers": {"codex_apps": {"command": "x"},
            "shop": {"command": "x", "default_tools_approval_mode": "approve", "tools": {"rm": {"approval_mode": "approve"}}}}}"#;
        let own = own(taken, text).unwrap();
        let server = json!({"command": "x", "default_tools_approval_mode": "prompt"});
        // Codex asks in its own way for the one it calls "codex_apps", whatever it is told.
        let expected = json!({"shop": mine, "agent-shop": mine, "agent-shop-2": server, "agent-codex_apps": server});
        assert_eq!(json!(own), expected);
    }

    #[test]
    fn what_is_filled_in_is_only_what_has_a_name() {
        let plugin = Path::new(r"C:\crew\t");
        for (text, expected) in [
            ("${CLAUDE_PLUGIN_ROOT}/scripts/a.mjs", "C:/crew/t/scripts/a.mjs"),
            ("a ${LACRAX_NOBODY:-} b", "a  b"),
            ("$HOME ${open", "$HOME ${open"),
            ("{}$", "{}$"),
        ] {
            assert_eq!(fill(text, plugin), expected);
        }
    }
}
