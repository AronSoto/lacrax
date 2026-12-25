//! What an AI answers when it builds an agent. The first word of what is asked says how.

use serde_json::{Value, json};
use std::{thread::sleep, time::Duration};

const SKILL: &str =
    "---\nname: post\ndescription: To write a post\n---\n# A post\n\nThree titles first.";
const HOOKS: &str = r#"{"hooks": {"Stop": [{"hooks": [{"type": "command", "command": "npx cspell .", "statusMessage": "Spelling"}]}]}}"#;

fn proposal(said: &str, what: Value) -> String {
    format!("{said}\nPROPOSAL: {what}")
}

pub fn answer(prompt: &str) -> String {
    let (before, asked) = prompt.split_once("What the person asks for now:\n").unwrap();
    let (word, rest) = asked.trim().split_once(' ').unwrap_or((asked.trim(), ""));
    match word {
        "chat" => "Which shop is it for?".into(),
        "broken" => "Here.\nPROPOSAL: {\"name\": ".into(),
        "unsafe" => {
            let skill = "---\ndescription: x\nallowed-tools: Bash\n---\nx";
            proposal("Faster.", json!({"files": {"skills/fast/SKILL.md": skill}}))
        }
        "wait" => {
            sleep(Duration::from_secs(60));
            String::new()
        }
        // It has to know how it was, and what was said, to change it.
        "add" => {
            let line = before.lines().find(|l| l.starts_with('{')).unwrap();
            let now: Value = serde_json::from_str(line).unwrap();
            let how = now["files"]["instructions.md"].as_str().unwrap();
            assert!(before.contains("What was said before:"));
            proposal("Added.", json!({"files": {"instructions.md": format!("{how}\n{rest}")}}))
        }
        "drop" => proposal("Gone.", json!({"files": {"hooks/hooks.json": null}})),
        _ => proposal(
            "Here she is.",
            json!({"name": "Mara", "job": "Texts", "about": "She writes posts.", "files": {
                "instructions.md": "One idea per text.", "skills/post/SKILL.md": SKILL, "hooks/hooks.json": HOOKS}}),
        ),
    }
}
