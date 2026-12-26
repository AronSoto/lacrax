//! What the events of a turn of Claude Code mean.

use crate::ai::{
    Ai, EventReader, Finish, Limit, Message, MessageKind, Verb, permissions, relative_path,
    truncate_text,
};
use serde_json::Value;
use std::path::Path;

pub(crate) fn on_event(r: &mut EventReader, e: &Value) {
    // What subagents do stays out of the conversation.
    if e["parent_tool_use_id"].is_string() {
        return;
    }
    match e["type"].as_str().unwrap_or_default() {
        "system" if e["subtype"] == "init" => {
            r.initialized = true;
            r.model = e["model"].as_str().unwrap_or_default().into();
        }
        "stream_event" => {
            if let Some(t) = e["event"]["delta"]["text"].as_str() {
                r.answered = true;
                r.partial.push_str(t);
            }
        }
        // Said by the program and not by its AI: the window tells it with its own words.
        "assistant" if e["error"] == "authentication_failed" => r.signed_out = true,
        "assistant" => {
            r.answered |= e["error"].is_null();
            let says_so = |c: &Value| c["text"].as_str().is_some_and(|t| t.contains("hit your"));
            let mut said = e["message"]["content"].as_array().into_iter().flatten();
            // Of the server in a hurry it says the same error, and that one is not of the plan.
            if e["error"] == "rate_limit" && r.spent.is_none() && said.any(says_so) {
                r.spent = Some(Limit::default());
            }
            for c in e["message"]["content"].as_array().into_iter().flatten() {
                match c["type"].as_str() {
                    Some("text") => {
                        r.partial.clear();
                        let text = c["text"].as_str().unwrap_or_default().trim().to_owned();
                        if !text.is_empty() {
                            r.messages.push(Message { text, ..Default::default() });
                        }
                    }
                    Some("tool_use") => {
                        let (verb, text) = describe_action(
                            &r.folder,
                            c["name"].as_str().unwrap_or_default(),
                            &c["input"],
                        );
                        let id = c["id"].as_str().unwrap_or_default().into();
                        r.messages.push(Message {
                            kind: MessageKind::Action,
                            text,
                            verb: Some(verb),
                            id,
                            live: true,
                            ..Default::default()
                        });
                    }
                    _ => {}
                }
            }
        }
        "user" => {
            for c in e["message"]["content"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|c| c["type"] == "tool_result")
            {
                if let Some(m) =
                    r.messages.iter_mut().rev().find(|m| c["tool_use_id"] == m.id.as_str())
                {
                    m.live = false;
                    m.error = c["is_error"] == true;
                    let result = text_of(&c["content"]);
                    let denial = permissions::denial(&result).filter(|_| m.error);
                    m.denied = denial.map(|(who, _)| who);
                    let text = denial.map_or(result.as_str(), |(_, asked)| asked);
                    m.result = truncate_text(text, 4000);
                }
            }
        }
        "rate_limit_event" => {
            let info = &e["rate_limit_info"];
            let window = |(key, kind): (&str, &str)| {
                let v = &info["unifiedWindows"][key];
                Some(Limit::new(kind, v["utilization"].as_f64()? * 100.0, moment(v)))
            };
            let known = [("five_hour", "session"), ("seven_day", "weekly_all")];
            r.limits = known.into_iter().filter_map(window).collect();
            r.spent = (info["status"] == "rejected").then(|| {
                let resets_at = moment(info);
                let which = r.limits.iter().find(|l| resets_at > 0 && l.resets_at == resets_at);
                Limit::new(which.map_or("", |l| &l.kind), 100.0, resets_at)
            });
        }
        "result" => {
            let u = |k: &str| e["usage"][k].as_u64().unwrap_or(0);
            r.tokens += u("input_tokens") + u("cache_creation_input_tokens") + u("output_tokens");
            r.partial.clear();
            let errors = e["errors"]
                .as_array()
                .map(|a| a.iter().filter_map(Value::as_str).collect::<Vec<_>>().join("\n"));
            let text = e["result"].as_str().map(str::to_owned).or(errors).unwrap_or_default();
            let error = e["is_error"] == true || e["subtype"] != "success";
            let limit = r.spent.take().filter(|_| error);
            let reason = (error && r.signed_out).then(|| Ai::Claude.signed_out());
            r.finish = Some(Finish { error, text, limit, reason });
        }
        _ => {}
    }
}

/// In its copy, or in the skills of its own agent, which is next to the copies.
fn place(folder: &str, path: &str) -> String {
    let home = Path::new(folder).ancestors().nth(3).unwrap_or(Path::new(""));
    let own = relative_path(&home.join("crew").to_string_lossy(), path);
    let is_own = own != relative_path("", path);
    match own.split_once('/').filter(|_| is_own) {
        Some((_, skill)) if skill.starts_with("skills/") => skill.to_owned(),
        _ => relative_path(folder, path),
    }
}

/// Claude Code does not say for which one it asks, but it says what it is.
pub(crate) fn is_about(asked: &Value, folder: &str, action: &Message) -> bool {
    let name = asked["tool_name"].as_str().unwrap_or_default();
    let (verb, text) = describe_action(folder, name, &asked["tool_input"]);
    action.verb == Some(verb) && action.text == text
}

fn describe_action(folder: &str, name: &str, e: &Value) -> (Verb, String) {
    let t = |k: &str| e[k].as_str().unwrap_or_default().to_owned();
    let path = |k: &str| place(folder, &t(k));
    match name {
        "Read" => (Verb::Read, path("file_path")),
        "Edit" | "MultiEdit" => (Verb::Edit, path("file_path")),
        "NotebookEdit" => (Verb::Edit, path("notebook_path")),
        "Write" => (Verb::Write, path("file_path")),
        "Bash" | "PowerShell" => (Verb::Run, t("command")),
        "Glob" | "Grep" => (Verb::Search, t("pattern")),
        "WebFetch" => (Verb::Open, t("url")),
        "WebSearch" => (Verb::Search, t("query")),
        "Agent" | "Task" => (Verb::Delegate, t("description")),
        "Skill" => (Verb::Use, t("skill")),
        "ExitPlanMode" => (Verb::Propose, String::new()),
        _ => (Verb::Use, name.replace("mcp__", "").replace("__", " ")),
    }
}

/// In milliseconds, or 0 if it was not said.
fn moment(v: &Value) -> i64 {
    v["resetsAt"].as_i64().unwrap_or(0) * 1000
}

fn text_of(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Array(a) => {
            a.iter().map(|c| c["text"].as_str().unwrap_or("[image]")).collect::<Vec<_>>().join("\n")
        }
        _ => String::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::TestFolder;
    use serde_json::json;

    #[test]
    fn a_figure_of_the_plan_is_told_once() {
        let folder = TestFolder::new();
        let file = folder.join("events.jsonl");
        let limit = r#"{"type":"rate_limit_event","rate_limit_info":{"unifiedWindows":{"five_hour":{"utilization":0.3}}}}"#;
        let mut reader = EventReader::new(Ai::Claude, "");
        std::fs::write(&file, format!("{limit}\n")).unwrap();
        assert!(reader.read(&file));
        assert_eq!(reader.new_limits(), [Limit::new("session", 30.0, 0)]);
        // More of the same task, with no figure: the one before may already be old.
        std::fs::write(&file, format!("{limit}\n{{\"type\":\"system\"}}\n")).unwrap();
        assert!(reader.read(&file));
        assert!(reader.new_limits().is_empty());
    }

    #[test]
    fn an_edit_names_its_file_also_in_a_notebook() {
        for (tool, key) in [("Edit", "file_path"), ("NotebookEdit", "notebook_path")] {
            let action = describe_action("C:/copy", tool, &serde_json::json!({key: "C:/copy/a.x"}));
            assert_eq!(action, (Verb::Edit, "a.x".to_owned()), "{tool}");
        }
    }

    #[test]
    fn a_document_of_its_own_agent_is_named_as_in_the_agent() {
        let folder = "C:/home/worktrees/1/a-task";
        for (path, told) in [
            ("C:\\home\\crew\\1\\skills\\post\\how.md", "skills/post/how.md"),
            ("C:/home/crew/1/hooks/a.mjs", "C:/home/crew/1/hooks/a.mjs"),
            ("C:/home/worktrees/1/a-task/skills/a.md", "skills/a.md"),
            ("C:/skills/a.md", "C:/skills/a.md"),
        ] {
            let action = describe_action(folder, "Read", &json!({"file_path": path}));
            assert_eq!(action, (Verb::Read, told.to_owned()));
        }
    }

    #[test]
    fn a_turn_without_limit_says_which_one_and_when_it_is_back() {
        let events = |lines: &[Value]| {
            let mut r = EventReader::new(Ai::Claude, "");
            lines.iter().for_each(|e| on_event(&mut r, e));
            r.finish.unwrap()
        };
        let window = |status: &str| {
            json!({"type": "rate_limit_event", "rate_limit_info": {
            "status": status, "resetsAt": 1798000000, "unifiedWindows": {
                "five_hour": {"utilization": 1.0, "resetsAt": 1798000000},
                "seven_day": {"utilization": 0.4, "resetsAt": 1798400000}}}})
        };
        let end = |error: bool| json!({"type": "result", "subtype": "success", "is_error": error, "result": "x"});
        let spent = Limit::new("session", 100.0, 1_798_000_000_000);
        assert_eq!(events(&[window("rejected"), end(true)]).limit, Some(spent));
        // It went through anyway, or it failed because of something else.
        assert_eq!(events(&[window("rejected"), end(false)]).limit, None);
        assert_eq!(events(&[window("rejected"), window("allowed"), end(true)]).limit, None);
        assert_eq!(events(&[end(true)]).limit, None);
        let says = |text: &str| {
            json!({"type": "assistant", "error": "rate_limit",
            "message": {"content": [{"type": "text", "text": text}]}})
        };
        let unknown = events(&[says("You've hit your weekly limit"), end(true)]).limit;
        assert_eq!(unknown, Some(Limit::default()));
        let busy = says("Server is temporarily limiting requests");
        assert_eq!(events(&[busy, end(true)]).limit, None);
    }
}
