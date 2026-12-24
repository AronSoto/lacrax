//! What the events of a turn mean.

use super::{
    Limit,
    permissions::{self, Denier},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::Path,
};

#[derive(Serialize, Clone, Copy, Default, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum MessageKind {
    User,
    #[default]
    Text,
    Action,
}

/// What an action does. The window says it in the present or in the past.
#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum Verb {
    Read,
    Edit,
    Write,
    Run,
    Search,
    Open,
    Delegate,
    Use,
    Propose,
}

#[derive(Serialize, Clone, Default, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Message {
    pub kind: MessageKind,
    pub text: String,
    /// Only for an action.
    pub verb: Option<Verb>,
    pub result: String,
    /// How many images the person attached.
    pub images: u32,
    /// Who did not allow it. What the person asked for is in `result`.
    pub denied: Option<Denier>,
    pub error: bool,
    pub live: bool,
    /// Its turn ended before it did.
    pub unfinished: bool,
    #[serde(skip)]
    pub id: String,
}

/// What an agent is on, in one line.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Doing {
    pub verb: Verb,
    pub text: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Question {
    pub question: String,
    #[serde(default)]
    pub options: Vec<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Finish {
    pub error: bool,
    pub text: String,
}

/// Reads events.jsonl in parts: only what is new since last time.
#[derive(Default)]
pub struct EventReader {
    position: u64,
    rest: Vec<u8>,
    folder: String,
    pub messages: Vec<Message>,
    pub partial: String,
    pub model: String,
    pub initialized: bool,
    pub tokens: u64,
    limits: Vec<Limit>,
    pub finish: Option<Finish>,
    /// How many actions the window was told about.
    told: usize,
}

impl EventReader {
    pub fn new(folder: &str) -> Self {
        Self { folder: folder.to_owned(), ..Default::default() }
    }

    /// Returns true when there was something new.
    pub fn read(&mut self, path: &Path) -> bool {
        let Ok(mut f) = File::open(path) else { return false };
        let mut fresh = Vec::new();
        if f.seek(SeekFrom::Start(self.position)).is_err()
            || f.read_to_end(&mut fresh).is_err()
            || fresh.is_empty()
        {
            return false;
        }
        self.position += fresh.len() as u64;
        self.rest.extend(fresh);
        // The last line may be half written: it waits for the next read.
        let Some(cut) = self.rest.iter().rposition(|b| *b == b'\n') else { return true };
        let lines: Vec<u8> = self.rest.drain(..=cut).collect();
        for l in lines.split(|b| *b == b'\n') {
            if let Ok(v) = serde_json::from_slice(l) {
                self.on_event(&v);
            }
        }
        true
    }

    /// The last action: between two of them it is still the best answer.
    pub fn doing(&self) -> Option<Doing> {
        let m = self.messages.iter().rfind(|m| m.kind == MessageKind::Action)?;
        let line = m.text.lines().next().unwrap_or_default();
        Some(Doing { verb: m.verb?, text: truncate_text(line, 200) })
    }

    /// Each figure once: said again later, it would hide a newer one.
    pub fn new_limits(&mut self) -> Vec<Limit> {
        std::mem::take(&mut self.limits)
    }

    /// True once for each new action.
    pub fn moved_on(&mut self) -> bool {
        let n = self.messages.iter().filter(|m| m.kind == MessageKind::Action).count();
        std::mem::replace(&mut self.told, n) != n
    }

    fn on_event(&mut self, e: &Value) {
        // What subagents do stays out of the conversation.
        if e["parent_tool_use_id"].is_string() {
            return;
        }
        match e["type"].as_str().unwrap_or_default() {
            "system" if e["subtype"] == "init" => {
                self.initialized = true;
                self.model = e["model"].as_str().unwrap_or_default().into();
            }
            "stream_event" => {
                if let Some(t) = e["event"]["delta"]["text"].as_str() {
                    self.partial.push_str(t);
                }
            }
            "assistant" => {
                for c in e["message"]["content"].as_array().into_iter().flatten() {
                    match c["type"].as_str() {
                        Some("text") => {
                            self.partial.clear();
                            let text = c["text"].as_str().unwrap_or_default().trim().to_owned();
                            if !text.is_empty() {
                                self.messages.push(Message { text, ..Default::default() });
                            }
                        }
                        Some("tool_use") => {
                            let (verb, text) = self.describe_action(
                                c["name"].as_str().unwrap_or_default(),
                                &c["input"],
                            );
                            let id = c["id"].as_str().unwrap_or_default().into();
                            self.messages.push(Message {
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
                        self.messages.iter_mut().rev().find(|m| c["tool_use_id"] == m.id.as_str())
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
                let windows = &e["rate_limit_info"]["unifiedWindows"];
                let window = |(key, kind): (&str, &str)| {
                    let v = &windows[key];
                    let resets_at = v["resetsAt"].as_i64().unwrap_or(0) * 1000;
                    Some(Limit::new(kind, v["utilization"].as_f64()? * 100.0, resets_at))
                };
                let known = [("five_hour", "session"), ("seven_day", "weekly_all")];
                self.limits = known.into_iter().filter_map(window).collect();
            }
            "result" => {
                let u = |k: &str| e["usage"][k].as_u64().unwrap_or(0);
                self.tokens +=
                    u("input_tokens") + u("cache_creation_input_tokens") + u("output_tokens");
                self.partial.clear();
                let errors = e["errors"]
                    .as_array()
                    .map(|a| a.iter().filter_map(Value::as_str).collect::<Vec<_>>().join("\n"));
                let text = e["result"].as_str().map(str::to_owned).or(errors).unwrap_or_default();
                self.finish = Some(Finish {
                    error: e["is_error"] == true || e["subtype"] != "success",
                    text,
                });
            }
            _ => {}
        }
    }

    fn short_path(&self, path: &str) -> String {
        relative_path(&self.folder, path)
    }

    fn describe_action(&self, name: &str, e: &Value) -> (Verb, String) {
        let t = |k: &str| e[k].as_str().unwrap_or_default().to_owned();
        match name {
            "Read" => (Verb::Read, self.short_path(&t("file_path"))),
            "Edit" | "MultiEdit" => (Verb::Edit, self.short_path(&t("file_path"))),
            "NotebookEdit" => (Verb::Edit, self.short_path(&t("notebook_path"))),
            "Write" => (Verb::Write, self.short_path(&t("file_path"))),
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
}

/// Path inside the worktree. Those outside are shown whole.
pub fn relative_path(folder: &str, path: &str) -> String {
    let normalize = |s: &str| s.replace('\\', "/").trim_end_matches('/').to_owned();
    let (c, r) = (normalize(folder), normalize(path));
    match r.get(..c.len()) {
        Some(p) if !c.is_empty() && p.eq_ignore_ascii_case(&c) => {
            match r[c.len()..].strip_prefix('/') {
                Some(x) => x.to_owned(),
                None if r.len() == c.len() => ".".into(),
                None => r,
            }
        }
        _ => r,
    }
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

pub fn truncate_text(s: &str, max: usize) -> String {
    match s.char_indices().nth(max) {
        Some((i, _)) => format!("{}…", &s[..i]),
        None => s.to_owned(),
    }
}

/// Splits off a closing question. If its JSON is not valid, everything stays as plain text.
pub fn split_question(text: &str) -> (String, Option<Question>) {
    match find_question(text) {
        Some((before, question)) => (before, Some(question)),
        None => (text.to_owned(), None),
    }
}

/// Models dress it up now and then: in bold, inside a code block or over several lines.
fn find_question(text: &str) -> Option<(String, Question)> {
    let is_dressing =
        |s: &str| s.replace("json", "").chars().all(|c| c.is_whitespace() || "*`".contains(c));
    let (before, after) = text.rsplit_once("QUESTION:")?;
    let (open, close) = (after.find('{')?, after.rfind('}')?);
    let line = before.rfind('\n').map_or(0, |i| i + 1);
    if !is_dressing(&before[line..]) || !is_dressing(&after[..open]) {
        return None;
    }
    let question: Question = serde_json::from_str(after.get(open..=close)?).ok()?;
    if question.question.trim().is_empty() || !is_dressing(&after[close + 1..]) {
        return None;
    }
    let mut before = before[..line].trim_end();
    if after[close + 1..].contains("```") && !after[..open].contains("```") {
        before = before.rsplit_once("```").map_or(before, |(text, _)| text.trim_end());
    }
    Some((before.to_owned(), question))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::TestFolder;

    #[test]
    fn paths() {
        assert_eq!(relative_path("C:\\x\\copy", "c:/X/copy/src/a.rs"), "src/a.rs");
        assert_eq!(relative_path("C:/x/copy", "C:/x/copy2/a.rs"), "C:/x/copy2/a.rs");
        assert_eq!(relative_path("C:/x/copy", "C:\\x\\copy"), ".");
        assert_eq!(relative_path("", "C:/a"), "C:/a");
    }

    #[test]
    fn a_figure_of_the_plan_is_told_once() {
        let folder = TestFolder::new();
        let file = folder.join("events.jsonl");
        let limit = r#"{"type":"rate_limit_event","rate_limit_info":{"unifiedWindows":{"five_hour":{"utilization":0.3}}}}"#;
        let mut reader = EventReader::new("");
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
        let reader = EventReader::new("C:/copy");
        for (tool, key) in [("Edit", "file_path"), ("NotebookEdit", "notebook_path")] {
            let action = reader.describe_action(tool, &serde_json::json!({key: "C:/copy/a.x"}));
            assert_eq!(action, (Verb::Edit, "a.x".to_owned()), "{tool}");
        }
    }

    #[test]
    fn a_question_is_found_however_the_model_dresses_it() {
        let json = r#"{"question": "Which?", "options": ["A", "B"]}"#;
        let pretty = "{\n  \"question\": \"Which?\",\n  \"options\": [\"A\", \"B\"]\n}";
        for text in [
            format!("Hi.\nQUESTION: {json}"),
            format!("Hi.\n\n`QUESTION: {json}`\n"),
            format!("Hi.\n\n**QUESTION:** {json}"),
            format!("Hi.\n\n**QUESTION:**\n```json\n{pretty}\n```"),
            format!("Hi.\n\n```\nQUESTION: {json}\n```"),
        ] {
            let (before, question) = split_question(&text);
            let question = question.unwrap_or_else(|| panic!("not found in {text:?}"));
            assert_eq!((before.as_str(), question.options.len()), ("Hi.", 2), "{text:?}");
        }
    }

    #[test]
    fn a_question_in_the_middle_is_only_text() {
        let quoted = r#"I would write QUESTION: {"question": "Which?"} at the end."#;
        assert_eq!(split_question(quoted), (quoted.to_owned(), None));
        let followed = "QUESTION: {\"question\": \"Which?\"}\nBut I went on.";
        assert_eq!(split_question(followed).1, None);
    }

    #[test]
    fn malformed_questions_stay_as_text() {
        assert_eq!(split_question("Hi\nQUESTION: {bad}"), ("Hi\nQUESTION: {bad}".into(), None));
        assert_eq!(split_question("QUESTION: {\"question\": \"\"}").1, None);
        assert_eq!(
            split_question("Hi\n`QUESTION: {\"question\": \"Yes?\"}`").1.unwrap().question,
            "Yes?"
        );
    }
}
