//! A name for a conversation: Claude Code gives those of its own app, and also this one.

use super::control::Control;
use crate::common::{Reason, Res};
use serde_json::json;
use std::path::Path;

/// In the language it is written in. Nothing while there is no subject yet, as in a greeting.
pub fn title(claude: &Path, folder: &Path, said: &str) -> Res<Option<String>> {
    // With its smallest model, and nothing to act with.
    let mut control = Control::open(claude, folder, &["--model", "haiku", "--tools", ""])?;
    control.say(&json!({"type": "control_request", "request_id": "open",
        "request": {"subtype": "initialize"}}));
    control.say(&json!({"type": "control_request", "request_id": "title",
        "request": {"subtype": "generate_session_title", "description": said, "persist": false}}));
    while let Some(v) = control.next() {
        if v["type"] == "control_response" && v["response"]["request_id"] == "title" {
            // One that does not know how to do it says so in its own way.
            let title = v["response"]["response"].get("title").ok_or(Reason::ClaudeSilent)?;
            return Ok(title.as_str().map(str::to_owned));
        }
    }
    Err(Reason::ClaudeSilent.into())
}
