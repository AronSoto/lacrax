//! The other hook: after each round of actions, what the person wrote meanwhile.

use crate::ai::{Run, said};
use serde_json::{Value, json};
use std::io::Read;

/// Entry point of the hook. With nothing to tell, it says nothing.
pub fn hook(run: Option<&String>) {
    let mut input = String::new();
    let read = std::io::stdin().read_to_string(&mut input);
    if let Some(answer) = run.filter(|_| read.is_ok()).and_then(|run| tell(&Run::new(run), &input))
    {
        println!("{answer}");
    }
}

fn tell(run: &Run, input: &str) -> Option<Value> {
    let input: Value = serde_json::from_str(input).ok()?;
    // A helper that heard it would keep it to itself.
    if !input["agent_id"].is_null() {
        return None;
    }
    let told: Vec<_> = said::take(run).into_iter().map(|(_, text)| text).collect();
    (!told.is_empty()).then(|| {
        let text = format!(
            "The person who asked for this task has just sent you one more message, while you work:\n\n{}",
            told.join("\n\n")
        );
        json!({"hookSpecificOutput": {"hookEventName": "PostToolBatch", "additionalContext": text}})
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::TestFolder;
    use std::fs;

    #[test]
    fn only_the_one_that_does_the_task_hears_the_person() {
        let folder = TestFolder::new();
        let run = Run::new(&*folder);
        fs::create_dir_all(run.said()).unwrap();
        fs::write(said::path(&run, "1"), r#"{"text": "In blue"}"#).unwrap();
        assert_eq!(tell(&run, "cut in the mid"), None);
        assert_eq!(tell(&run, r#"{"agent_id": "a helper"}"#), None);
        let answer = tell(&run, r#"{"tool_calls": []}"#).unwrap();
        let text = answer["hookSpecificOutput"]["additionalContext"].as_str().unwrap();
        assert!(text.ends_with("\n\nIn blue"), "{text}");
        assert_eq!(tell(&run, "{}"), None, "it is told once");
    }
}
