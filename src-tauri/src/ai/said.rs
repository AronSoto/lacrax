//! What the person writes while a turn works: it waits on disk until its agent reads it.

use crate::common::now;
use serde_json::Value;
use std::{
    fs,
    path::{Path, PathBuf},
};
use uuid::Uuid;

/// Claude Code takes 10,000 characters at a time, and cuts the rest.
const MOST: usize = 9000;

pub fn folder(run: &Path) -> PathBuf {
    run.join("said")
}

fn names(run: &Path) -> Vec<String> {
    let all = fs::read_dir(folder(run)).into_iter().flatten().flatten();
    let mut names: Vec<_> = all.filter_map(|e| e.file_name().into_string().ok()).collect();
    // Each one starts with its moment.
    names.sort();
    names
}

/// A name that goes after all the others, also with several in the same moment.
pub fn next_id(run: &Path) -> String {
    let moment = |name: &String| name.get(..13)?.parse::<i64>().ok();
    let last = names(run).iter().filter_map(moment).max().unwrap_or_default();
    format!("{:013}-{}", now().max(last + 1), Uuid::new_v4())
}

/// Those that nobody has read, in the order they were written.
pub fn waiting(run: &Path) -> Vec<(String, Value)> {
    let read = |name: String| {
        let said = fs::read(folder(run).join(&name)).ok()?;
        Some((name.strip_suffix(".json")?.to_owned(), serde_json::from_slice(&said).ok()?))
    };
    names(run).into_iter().filter(|n| n.ends_with(".json")).filter_map(read).collect()
}

/// Those that its agent read, each with how much the turn had said by then.
pub fn heard(run: &Path) -> Vec<(u64, String)> {
    let read = |name: String| {
        let (_, position) = name.strip_suffix(".read")?.rsplit_once('.')?;
        let said: Value = serde_json::from_slice(&fs::read(folder(run).join(&name)).ok()?).ok()?;
        Some((position.parse().ok()?, said["text"].as_str()?.to_owned()))
    };
    names(run).into_iter().filter_map(read).collect()
}

/// What its agent can be told right now. It is theirs: the person can no longer take it back.
pub fn take(run: &Path) -> Vec<(String, String)> {
    let (mut told, mut room) = (Vec::new(), MOST);
    for (id, said) in waiting(run) {
        let has_files = said["attached"].as_array().is_some_and(|all| !all.is_empty());
        let text = said["text"].as_str().unwrap_or_default().to_owned();
        let length = text.chars().count();
        // What goes with files is told when it ends, and the ones after it do not go before.
        if said["images"].as_u64() > Some(0) || has_files || length > room {
            break;
        }
        let position = fs::metadata(run.join("events.jsonl")).map_or(0, |m| m.len());
        // By its name only one wins: whoever reads it, or the person who takes it back.
        if fs::rename(path(run, &id), folder(run).join(format!("{id}.{position}.read"))).is_ok() {
            room -= length;
            told.push((id, text));
        }
    }
    told
}

/// It did not get to its agent after all.
pub fn give_back(run: &Path, id: &str) {
    let mark = format!("{id}.");
    for name in names(run).iter().filter(|n| n.starts_with(&mark) && n.ends_with(".read")) {
        let _ = fs::rename(folder(run).join(name), path(run, id));
    }
}

/// False when its agent was faster.
pub fn remove(run: &Path, id: &str) -> bool {
    waiting(run).iter().any(|(known, _)| known == id) && fs::remove_file(path(run, id)).is_ok()
}

pub fn path(run: &Path, id: &str) -> PathBuf {
    folder(run).join(format!("{id}.json"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::TestFolder;
    use serde_json::json;

    fn say(run: &Path, id: &str, said: Value) {
        fs::create_dir_all(folder(run)).unwrap();
        fs::write(path(run, id), said.to_string()).unwrap();
    }

    fn ids(run: &Path) -> Vec<String> {
        waiting(run).into_iter().map(|(id, _)| id).collect()
    }

    #[test]
    fn each_message_is_read_or_taken_back_and_never_both() {
        let run = TestFolder::new();
        fs::write(run.join("events.jsonl"), "12345").unwrap();
        for (id, text) in [("1-a", "one"), ("2-b", "two"), ("3-c", "three")] {
            say(&run, id, json!({"text": text}));
        }
        assert!(remove(&run, "2-b") && !remove(&run, "2-b"));
        assert!(!remove(&run, "../said/1-a"), "it is not a path");
        let told = [("1-a", "one"), ("3-c", "three")].map(|(i, t)| (i.to_owned(), t.to_owned()));
        assert_eq!(take(&run), told);
        assert!(!remove(&run, "1-a") && take(&run).is_empty());
        assert_eq!(heard(&run), [(5, "one".into()), (5, "three".into())]);
        give_back(&run, "3-c");
        assert_eq!((ids(&run), heard(&run).len()), (vec!["3-c".to_owned()], 1));
    }

    #[test]
    fn what_cannot_go_now_waits_with_all_that_came_after() {
        let run = TestFolder::new();
        say(&run, "1", json!({"text": "short"}));
        say(&run, "2", json!({"text": "x".repeat(MOST)}));
        say(&run, "3", json!({"text": "after"}));
        assert_eq!(take(&run).len(), 1);
        assert_eq!(ids(&run), ["2", "3"]);
        assert_eq!(take(&run).len(), 1, "alone it fits");
        for more in [json!({"text": "look", "images": 1}), json!({"attached": [{"name": "a.pdf"}]})]
        {
            say(&run, "1", more);
            assert!(take(&run).is_empty());
            assert_eq!(ids(&run), ["1", "3"]);
        }
        say(&run, "1", json!({"text": "look", "images": 0, "attached": []}));
        assert_eq!(take(&run).len(), 2);
    }
}
