//! What an AI answers when it builds an agent. The first word of what is asked says how.

use std::{path::Path, process::exit, thread::sleep, time::Duration};

const SKILL: &str =
    "---\nname: post\ndescription: To write a post\n---\n# A post\n\nThree titles first.";
const HOOKS: &str = r#"{"hooks": {"Stop": [{"hooks": [{"type": "command", "command": "npx cspell .", "statusMessage": "Spelling"}]}]}}"#;

fn proposal(said: &str, what: &str) -> String {
    format!("{said}\n<proposal>\n{what}</proposal>")
}

fn file(path: &str, text: &str) -> String {
    format!("<file path=\"{path}\">\n{text}\n</file>\n")
}

/// `live` says a part of the answer before it is whole.
pub(crate) fn answer(prompt: &str, images: usize, live: impl Fn(&str)) -> String {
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
        "look" => {
            let given = before.split_once("is an order for you:\n").map_or("nothing", |x| x.1);
            format!("{images} images, and {}", given.trim())
        }
        // It goes away without a word, until the test says so.
        "falls" => {
            if !Path::new("go").exists() {
                exit(1);
            }
            format!("{images} images")
        }
        // Half of it, and the rest when the test says so.
        "slowly" => {
            let how = file("instructions.md", "One idea per text.");
            let whole = format!("Here she is.\n<proposal>\nname: Mara\njob: Texts\n{how}");
            live(&whole);
            live("<file path=\"skills/post/SKILL.md\">\n---\nname: po");
            while !Path::new("go").exists() {
                sleep(Duration::from_millis(20));
            }
            format!("{whole}{}</proposal>", file("skills/post/SKILL.md", SKILL))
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
