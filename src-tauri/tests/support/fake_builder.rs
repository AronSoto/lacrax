//! What an AI answers when it builds an agent. The first word of what is asked says how.

use std::{thread::sleep, time::Duration};

const SKILL: &str =
    "---\nname: post\ndescription: To write a post\n---\n# A post\n\nThree titles first.";
const HOOKS: &str = r#"{"hooks": {"Stop": [{"hooks": [{"type": "command", "command": "npx cspell .", "statusMessage": "Spelling"}]}]}}"#;

fn proposal(said: &str, what: &str) -> String {
    format!("{said}\n<proposal>\n{what}</proposal>")
}

fn file(path: &str, text: &str) -> String {
    format!("<file path=\"{path}\">\n{text}\n</file>\n")
}

pub fn answer(prompt: &str) -> String {
    let (before, asked) = prompt.split_once("What the person asks for now:\n").unwrap();
    let (word, rest) = asked.trim().split_once(' ').unwrap_or((asked.trim(), ""));
    match word {
        "chat" => "Which shop is it for?".into(),
        "broken" => "Here.\n<proposal>\nname: ".into(),
        "unsafe" => {
            let skill = "---\ndescription: x\nallowed-tools: Bash\n---\nx";
            proposal("Faster.", &file("skills/fast/SKILL.md", skill))
        }
        "wait" => {
            sleep(Duration::from_secs(60));
            String::new()
        }
        // It has to know how it was, and what was said, to change it.
        "add" => {
            let (_, how) = before.split_once("<file path=\"instructions.md\">\n").unwrap();
            let (how, _) = how.split_once("\n</file>").unwrap();
            assert!(before.contains("What was said before:"));
            proposal("Added.", &file("instructions.md", &format!("{how}\n{rest}")))
        }
        "drop" => proposal("Gone.", "<remove path=\"hooks/hooks.json\"/>\n"),
        _ => {
            let name = if word == "named" { rest } else { "Mara" };
            let who = format!("name: {name}\njob: Texts\nabout: She writes posts.\n");
            let how = file("instructions.md", "One idea per text.");
            let does = [file("skills/post/SKILL.md", SKILL), file("hooks/hooks.json", HOOKS)];
            proposal("Here she is.", &format!("{who}{how}{}", does.concat()))
        }
    }
}
