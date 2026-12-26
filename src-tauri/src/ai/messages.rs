//! What is said in a conversation, whichever AI says it.

use super::permissions::Denier;
use crate::db::Attached;
use serde::{Deserialize, Serialize};

#[derive(Serialize, Clone, Copy, Default, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum MessageKind {
    User,
    #[default]
    Text,
    Action,
    /// What the person wrote while it worked.
    Said,
}

/// What an action does. The window says it in the present or in the past.
#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum Verb {
    Read,
    Edit,
    Write,
    Delete,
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
    /// The files and the folders that went with them.
    pub attached: Vec<Attached>,
    /// Who did not allow it. What the person asked for is in `result`.
    pub denied: Option<Denier>,
    /// The person was asked for it, and let it through.
    pub allowed: bool,
    /// Its agent has not read it yet: with this, the person can take it back.
    pub waiting: Option<String>,
    pub error: bool,
    pub live: bool,
    /// Its turn ended before it did.
    pub unfinished: bool,
    #[serde(skip)]
    pub id: String,
    /// How much the turn had said before it.
    #[serde(skip)]
    pub at: u64,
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

    #[test]
    fn paths() {
        assert_eq!(relative_path("C:\\x\\copy", "c:/X/copy/src/a.rs"), "src/a.rs");
        assert_eq!(relative_path("C:/x/copy", "C:/x/copy2/a.rs"), "C:/x/copy2/a.rs");
        assert_eq!(relative_path("C:/x/copy", "C:\\x\\copy"), ".");
        assert_eq!(relative_path("", "C:/a"), "C:/a");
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
