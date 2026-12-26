//! What the events of a turn of Codex mean. The ones named `lacrax/` are written by `bridge.rs`.

use super::{account::read_limits, reads};
use crate::{
    ai::{
        Ai, EventReader, Finish, Message, MessageKind, Verb, permissions, relative_path,
        truncate_text,
    },
    common::Reason,
};
use serde_json::Value;

fn text(v: &Value) -> String {
    v.as_str().unwrap_or_default().to_owned()
}

pub(crate) fn on_event(r: &mut EventReader, e: &Value) {
    let (method, p) = (e["method"].as_str().unwrap_or_default(), &e["params"]);
    if method == "lacrax/opened" {
        (r.session, r.model) = (text(&p["threadId"]), text(&p["model"]));
        r.agent = text(&p["agent"]);
        return;
    }
    // What its helpers do, each in a conversation of its own, stays out of this one.
    if p["threadId"].as_str().is_some_and(|t| t != r.session) {
        return;
    }
    match method {
        "turn/started" => r.initialized = true,
        "item/agentMessage/delta" => {
            r.answered = true;
            r.partial.push_str(p["delta"].as_str().unwrap_or_default());
        }
        "item/started" => start(r, &p["item"]),
        "item/completed" => complete(r, &p["item"]),
        "lacrax/denied" => deny(r, p),
        // On going back to a conversation, Codex repeats what it had used.
        "thread/tokenUsage/updated" if r.initialized => {
            let used = |k: &str| p["tokenUsage"]["last"][k].as_u64().unwrap_or(0);
            let fresh = used("inputTokens").saturating_sub(used("cachedInputTokens"));
            r.tokens += fresh + used("outputTokens");
        }
        "account/rateLimits/updated" => {
            r.limits = read_limits(&p["rateLimits"]);
            // Until all of them are back, there is nothing to work with.
            let full = r.limits.iter().filter(|l| l.used >= 99.0).max_by_key(|l| l.resets_at);
            r.spent = full.cloned().or(r.spent.take());
        }
        "turn/completed" => finish(r, &p["turn"]),
        "lacrax/failed" => {
            let is_unguarded = p["reason"] == "codex_unguarded";
            r.answered |= !r.messages.is_empty();
            r.finish = Some(Finish {
                error: true,
                text: text(&p["message"]),
                limit: None,
                reason: is_unguarded.then_some(Reason::CodexUnguarded),
            });
        }
        _ => {}
    }
}

fn finish(r: &mut EventReader, turn: &Value) {
    r.partial.clear();
    let error = turn["status"] != "completed";
    // Which window it was, and when it is back, was told before with the figures of the plan.
    let is_spent = turn["error"]["codexErrorInfo"] == "usageLimitExceeded";
    let limit = (error && is_spent).then(|| r.spent.take().unwrap_or_default());
    let said = r.messages.iter().rfind(|m| m.kind == MessageKind::Text).map(|m| m.text.clone());
    let text = if error { text(&turn["error"]["message"]) } else { said.unwrap_or_default() };
    let is_out = error && turn["error"]["codexErrorInfo"] == "unauthorized";
    let reason = is_out.then(|| Ai::Codex.signed_out());
    r.answered |= !r.messages.is_empty();
    r.finish = Some(Finish { error, text, limit, reason });
}

fn start(r: &mut EventReader, item: &Value) {
    if item["type"] == "agentMessage" {
        r.partial.clear();
    }
    for (verb, text) in actions(&r.folder, &r.agent, item) {
        r.messages.push(Message {
            kind: MessageKind::Action,
            text,
            verb: Some(verb),
            id: item["id"].as_str().unwrap_or_default().into(),
            live: true,
            ..Default::default()
        });
    }
}

fn complete(r: &mut EventReader, item: &Value) {
    if matches!(item["type"].as_str(), Some("agentMessage" | "plan")) {
        r.partial.clear();
        let text = text(&item["text"]).trim().to_owned();
        if !text.is_empty() {
            r.messages.push(Message { text, ..Default::default() });
        }
        return;
    }
    let id = item["id"].as_str().unwrap_or_default();
    // Some only say that they ended.
    if !r.messages.iter().any(|m| m.id == id && m.kind == MessageKind::Action) {
        start(r, item);
    }
    let error = matches!(item["status"].as_str(), Some("failed" | "declined"));
    let result = truncate_text(&result_of(item), 4000);
    for m in r.messages.iter_mut().filter(|m| m.id == id && m.kind == MessageKind::Action) {
        (m.live, m.error) = (false, error);
        // What the person asked for instead is already there.
        if m.denied.is_none() {
            m.result = result.clone();
        }
    }
}

/// An MCP tool asks without saying which action it is: it is the one that is waiting.
fn deny(r: &mut EventReader, p: &Value) {
    let Some((who, asked)) = p["message"].as_str().and_then(permissions::denial) else { return };
    let last = r.messages.iter().rfind(|m| m.live && m.kind == MessageKind::Action);
    let id = p["itemId"].as_str().map(str::to_owned).or(last.map(|m| m.id.clone()));
    for m in r.messages.iter_mut().filter(|m| Some(&m.id) == id.as_ref()) {
        (m.live, m.error, m.denied, m.result) = (false, true, Some(who), asked.to_owned());
    }
}

/// Codex says for which one it asks, but not when it is a tool of a server.
pub(crate) fn is_about(asked: &Value, action: &Message) -> bool {
    let p = &asked["params"];
    match p["itemId"].as_str() {
        Some(id) => action.id == id,
        None => {
            let tool = format!("{} {}", text(&p["serverName"]), text(&p["_meta"]["tool_name"]));
            action.verb == Some(Verb::Use) && action.text == tool
        }
    }
}

/// What an item does: nothing when it only thinks, and several things when it is of several files.
fn actions(folder: &str, agent: &str, item: &Value) -> Vec<(Verb, String)> {
    let one = |verb: Verb, text: String| vec![(verb, text)];
    match item["type"].as_str().unwrap_or_default() {
        "commandExecution" => {
            let line = text(&item["command"]);
            let from = item["cwd"].as_str().unwrap_or(folder);
            match reads::looked_at(&line, from, folder, agent) {
                looks if !looks.is_empty() => looks,
                _ => one(Verb::Run, reads::script(&line).unwrap_or(line)),
            }
        }
        "fileChange" => {
            let changes = item["changes"].as_array().into_iter().flatten();
            let read = |c: &Value| {
                let verb = match c["kind"]["type"].as_str() {
                    Some("add") => Verb::Write,
                    Some("delete") => Verb::Delete,
                    _ => Verb::Edit,
                };
                (verb, relative_path(folder, c["path"].as_str().unwrap_or_default()))
            };
            changes.map(read).collect()
        }
        "mcpToolCall" => {
            one(Verb::Use, format!("{} {}", text(&item["server"]), text(&item["tool"])))
        }
        "dynamicToolCall" => one(Verb::Use, text(&item["tool"])),
        "webSearch" => one(Verb::Search, text(&item["query"])),
        "imageView" => one(Verb::Read, relative_path(folder, &text(&item["path"]))),
        "collabAgentToolCall" if item["tool"] == "spawnAgent" => {
            one(Verb::Delegate, text(&item["prompt"]))
        }
        _ => Vec::new(),
    }
}

fn result_of(item: &Value) -> String {
    let said = item["result"]["content"].as_array().into_iter().flatten();
    let said: Vec<_> = said.map(|c| c["text"].as_str().unwrap_or("[image]")).collect();
    [&item["aggregatedOutput"], &item["error"]["message"]]
        .into_iter()
        .find_map(Value::as_str)
        .map_or_else(|| said.join("\n"), str::to_owned)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::{Limit, permissions::Denier};
    use serde_json::json;

    fn read(events: &[(&str, Value)]) -> EventReader {
        let mut r = EventReader::new(Ai::Codex, r"C:\copy");
        on_event(
            &mut r,
            &json!({"method": "lacrax/opened", "params": {"threadId": "t", "model": "gpt-6-luna"}}),
        );
        for (method, params) in events {
            on_event(&mut r, &json!({"method": method, "params": params}));
        }
        r
    }

    #[test]
    fn a_conversation_with_what_it_ran_and_what_it_changed() {
        let line =
            r"'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe' -Command 'node --test'";
        // Out of Windows that shell can be anything, and it is told.
        let ran = if cfg!(windows) { "node --test" } else { line };
        let command = |status: &str, output: Value| {
            json!({"threadId": "t", "item": {"type": "commandExecution",
            "id": "1", "command": line, "status": status, "aggregatedOutput": output}})
        };
        let edit = json!({"threadId": "t", "item": {"type": "fileChange", "id": "2", "status": "completed", "changes": [
            {"path": r"C:\copy\a.ts", "kind": {"type": "update"}}, {"path": r"C:\copy\b.ts", "kind": {"type": "add"}},
            {"path": r"C:\copy\old.ts", "kind": {"type": "delete"}}]}});
        let said = |text: &str| json!({"threadId": "t", "item": {"type": "agentMessage", "id": "3", "text": text}});
        let r = read(&[
            ("turn/started", json!({"threadId": "t"})),
            ("item/started", command("inProgress", Value::Null)),
            ("item/completed", command("failed", json!("1 failed"))),
            ("item/completed", edit),
            ("item/agentMessage/delta", json!({"threadId": "t", "delta": "Al"})),
            ("item/completed", said("All set")),
            // A helper of its own: its work is not told twice.
            (
                "item/completed",
                json!({"threadId": "other", "item": {"type": "agentMessage", "text": "Mine"}}),
            ),
            ("turn/completed", json!({"threadId": "t", "turn": {"status": "completed"}})),
        ]);
        let told: Vec<_> = r
            .messages
            .iter()
            .map(|m| (m.verb, m.text.as_str(), m.result.as_str(), m.error))
            .collect();
        assert_eq!(
            told,
            [
                (Some(Verb::Run), ran, "1 failed", true),
                (Some(Verb::Edit), "a.ts", "", false),
                (Some(Verb::Write), "b.ts", "", false),
                (Some(Verb::Delete), "old.ts", "", false),
                (None, "All set", "", false),
            ]
        );
        assert!(r.initialized && r.partial.is_empty() && !r.messages.iter().any(|m| m.live));
        assert_eq!((r.session.as_str(), r.model.as_str()), ("t", "gpt-6-luna"));
        let end = Finish { error: false, text: "All set".into(), limit: None, reason: None };
        assert_eq!(r.finish, Some(end));
    }

    #[test]
    #[cfg(windows)]
    fn what_it_only_reads_is_not_told_as_a_command() {
        let ran = |id: &str, script: &str, status: &str| {
            let line = format!(
                r"'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe' -Command '{script}'"
            );
            let item = json!({"type": "commandExecution", "id": id, "command": line,
                "cwd": r"C:\copy\src", "status": status, "aggregatedOutput": "x"});
            ("item/completed", json!({"threadId": "t", "item": item}))
        };
        let r = read(&[
            ran("1", "Get-Content a.ts; Get-Content ../b.ts", "completed"),
            ran("2", "rg -n total", "completed"),
            ran("3", "Get-Content gone.ts", "failed"),
            ran("4", "Get-Content ../../secret.txt", "completed"),
        ]);
        let told: Vec<_> =
            r.messages.iter().map(|m| (m.verb.unwrap(), m.text.as_str(), m.error)).collect();
        assert_eq!(
            told,
            [
                (Verb::Read, "src/a.ts", false),
                (Verb::Read, "b.ts", false),
                (Verb::Search, "rg -n total", false),
                (Verb::Read, "src/gone.ts", true),
                (Verb::Run, "Get-Content ../../secret.txt", false),
            ]
        );
        assert!(r.messages.iter().all(|m| m.result == "x" && !m.live));
    }

    #[test]
    fn a_denial_says_whose_it_was_and_what_they_asked_for() {
        let item = |status: &str| json!({"threadId": "t", "item": {"type": "commandExecution", "id": "1", "command": "rm a", "status": status}});
        let denied = |id: Value| {
            let message =
                "The person denied this permission. They ask you to do this instead: keep it";
            json!({"threadId": "t", "itemId": id, "message": message})
        };
        for id in [json!("1"), Value::Null] {
            let r = read(&[
                ("item/started", item("inProgress")),
                ("lacrax/denied", denied(id)),
                ("item/completed", item("declined")),
            ]);
            let m = &r.messages[0];
            assert_eq!(
                (m.denied, m.result.as_str(), m.live),
                (Some(Denier::Person), "keep it", false)
            );
        }
    }

    #[test]
    fn only_what_this_turn_used_counts() {
        let used = json!({"threadId": "t", "tokenUsage": {"last": {"inputTokens": 100, "cachedInputTokens": 80, "outputTokens": 5}}});
        let events = [
            ("thread/tokenUsage/updated", used.clone()),
            ("turn/started", json!({"threadId": "t"})),
            ("thread/tokenUsage/updated", used.clone()),
            ("thread/tokenUsage/updated", used),
        ];
        assert_eq!(read(&events).tokens, 50);
    }

    #[test]
    fn running_out_of_plan_is_not_any_other_failure() {
        let ends = |info: Value| {
            let turn = json!({"status": "failed", "error": {"message": "No more", "codexErrorInfo": info}});
            read(&[("turn/completed", json!({"threadId": "t", "turn": turn}))]).finish.unwrap()
        };
        assert_eq!(ends(json!("usageLimitExceeded")).limit, Some(Limit::default()));
        let other = ends(json!("serverOverloaded"));
        assert!(other.error && other.limit.is_none() && other.text == "No more");
    }

    #[test]
    fn the_end_brings_the_window_that_ran_out() {
        let window = |used: u32, resets_at: u32| json!({"usedPercent": used, "windowDurationMins": 300, "resetsAt": resets_at});
        let told = |primary: Value, secondary: Value| {
            let limits = json!({"limitId": "codex", "primary": primary, "secondary": secondary});
            ("account/rateLimits/updated", json!({"rateLimits": limits}))
        };
        let end = |events: &[(&str, Value)]| {
            let mut r = read(events);
            // The figures of the account take them away as they come.
            r.new_limits();
            let error = json!({"message": "No more", "codexErrorInfo": "usageLimitExceeded"});
            let turn = json!({"threadId": "t", "turn": {"status": "failed", "error": error}});
            on_event(&mut r, &json!({"method": "turn/completed", "params": turn}));
            r.finish.unwrap().limit.unwrap().resets_at
        };
        assert_eq!(end(&[told(window(100, 7), window(40, 9))]), 7000);
        assert_eq!(end(&[told(window(100, 7), window(100, 9))]), 9000);
        assert_eq!(end(&[told(window(60, 7), window(40, 9))]), 0);
    }
}
