//! A permission waits on disk and outlives the window. Any failure or silence is a no.

use super::truncate_text;
use crate::common::{Reason, Res};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    thread::sleep,
    time::{Duration, Instant},
};
use uuid::Uuid;

/// What it wants to do. The window has a title for each.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Debug)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum RequestKind {
    Command,
    Edit,
    Write,
    Delete,
    /// Several files at once.
    Changes,
    Read,
    WebPage,
    WebSearch,
    Plan,
    Tool,
}

/// Who left an action undone.
#[derive(Serialize, Clone, Copy, PartialEq, Debug)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum Denier {
    Person,
    Time,
}

#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct PermissionRequest {
    pub id: String,
    pub kind: RequestKind,
    /// What is being approved, whole: a command, a change or an address.
    pub code: String,
    pub detail: String,
    /// The same in a few words, for a notice.
    pub subject: String,
    /// An edit that changes every match in the file, and not only the one it shows.
    pub everywhere: bool,
    /// The folder where a command would run, when it is not the copy of the task.
    pub outside: String,
    /// Only for commands: lets this exact one be remembered.
    pub command: Option<String>,
}

impl PermissionRequest {
    pub fn new(id: String, kind: RequestKind, code: String, detail: String) -> Self {
        // The lines of an edit say nothing in a notice: there, its file.
        let is_file = matches!(
            kind,
            RequestKind::Edit | RequestKind::Write | RequestKind::Delete | RequestKind::Changes
        );
        let subject = truncate_text(if is_file { &detail } else { &code }, 180);
        let command = (kind == RequestKind::Command).then(|| code.clone());
        let (everywhere, outside) = (false, String::new());
        Self { id, kind, code, detail, subject, everywhere, outside, command }
    }
}

pub fn write_whole(path: &Path, text: &[u8]) -> Res<()> {
    // To a temporary file first: nobody reads a half-written one.
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, text)
        .and_then(|_| fs::rename(&tmp, path))
        .map_err(|e| Reason::FileNotSaved.with(format!("{}: {e}", path.display())))
}

fn folder(run: &Path) -> PathBuf {
    run.join("permissions")
}

// The agent reads them, and with Claude they come back as the result of the action.
pub const DENIED: &str = "The person denied this permission.";
const ASKS: &str = " They ask you to do this instead: ";
pub const EXPIRED: &str = "Nobody answered in time, so the permission was denied.";

/// Who denied an action, and what the person asked for instead.
pub fn denial(result: &str) -> Option<(Denier, &str)> {
    if result.starts_with(EXPIRED) {
        return Some((Denier::Time, ""));
    }
    let rest = result.strip_prefix(DENIED)?;
    Some((Denier::Person, rest.strip_prefix(ASKS).unwrap_or_default()))
}

pub enum Answer {
    Allowed,
    /// With what the agent is told.
    Denied(String),
}

fn read_answer(response: &Path) -> Result<Answer, String> {
    let bytes = fs::read(response).map_err(|e| e.to_string())?;
    let r: Value = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
    Ok(if r["allow"] == true {
        Answer::Allowed
    } else {
        Answer::Denied(r["message"].as_str().unwrap_or(DENIED).to_owned())
    })
}

/// Leaves a request on disk and waits for the person, until its time ends or `is_gone`.
pub fn ask(
    run: &Path,
    deadline: Duration,
    request: &[u8],
    is_gone: impl Fn() -> bool,
) -> Result<Answer, String> {
    let (id, dir) = (Uuid::new_v4(), folder(run));
    write_whole(&dir.join(format!("{id}.request.json")), request).map_err(|e| e.detail)?;
    let response = dir.join(format!("{id}.response.json"));
    let started_at = Instant::now();
    loop {
        if response.exists() {
            return read_answer(&response);
        }
        if run.join("done").exists() {
            return Err("the task already ended".into());
        }
        if started_at.elapsed() >= deadline || is_gone() {
            // It stops waiting on the window too. An answer that comes right now is the one.
            let denied = json!({"allow": false, "message": EXPIRED}).to_string();
            let left =
                fs::File::create_new(&response).and_then(|mut f| f.write_all(denied.as_bytes()));
            return match left {
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => read_answer(&response),
                _ => Ok(Answer::Denied(EXPIRED.into())),
            };
        }
        sleep(Duration::from_millis(200));
    }
}

/// What the person let through in a turn, as its AI asked for it, the oldest first.
pub fn allowed(run: &Path) -> Vec<Value> {
    let read = |path: &Path| serde_json::from_slice::<Value>(&fs::read(path).ok()?).ok();
    let mut all: Vec<_> = fs::read_dir(folder(run))
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let id = e.file_name().to_str()?.strip_suffix(".request.json")?.to_owned();
            let answer = read(&folder(run).join(format!("{id}.response.json")))?;
            let when = e.metadata().and_then(|m| m.modified()).ok()?;
            (answer["allow"] == true).then_some((when, id, e.path()))
        })
        .collect();
    all.sort();
    all.iter().filter_map(|(_, _, path)| read(path)).collect()
}

/// The oldest request without an answer, as its AI sent it.
pub fn pending(run: &Path) -> Option<(String, Value)> {
    fs::read_dir(folder(run))
        .ok()?
        .flatten()
        .filter_map(|e| {
            let id = e.file_name().to_str()?.strip_suffix(".request.json")?.to_owned();
            let unanswered = !folder(run).join(format!("{id}.response.json")).exists();
            unanswered.then_some((e.metadata().and_then(|m| m.modified()).ok()?, id, e.path()))
        })
        .min()
        .and_then(|(_, id, path)| Some((id, serde_json::from_slice(&fs::read(path).ok()?).ok()?)))
}

pub fn answer(run: &Path, id: &str, allow: bool, message: Option<&str>) -> Res<()> {
    let id = Uuid::parse_str(id).map_err(|_| Reason::RequestGone)?;
    let dir = folder(run);
    let response = dir.join(format!("{id}.response.json"));
    // Also when it ran out of time: whoever asked already went on without it.
    if !dir.join(format!("{id}.request.json")).exists() || response.exists() {
        return Err(Reason::RequestGone.into());
    }
    let message = message.map(str::trim).filter(|m| !m.is_empty());
    let text = message.map(|m| format!("{DENIED}{ASKS}{m}"));
    write_whole(&response, json!({"allow": allow, "message": text}).to_string().as_bytes())
}

/// Lines of an edit, with what did not change as context.
pub fn diff_lines(before: &str, after: &str) -> String {
    let (a, b): (Vec<&str>, Vec<&str>) = (before.lines().collect(), after.lines().collect());
    // shared[i, j]: how many lines the rest of both have in common, in order.
    let width = b.len() + 1;
    // Computed on every round while it waits: a huge edit is shown as all out and all in.
    let comparable = a.len() * b.len() <= 1_000_000;
    let mut shared = vec![0u32; if comparable { (a.len() + 1) * width } else { 0 }];
    for i in (0..a.len()).rev().filter(|_| comparable) {
        for j in (0..b.len()).rev() {
            shared[i * width + j] = if a[i] == b[j] {
                shared[(i + 1) * width + j + 1] + 1
            } else {
                shared[(i + 1) * width + j].max(shared[i * width + j + 1])
            };
        }
    }
    let (mut i, mut j, mut lines) = (0, 0, Vec::with_capacity(a.len() + b.len()));
    while i < a.len() || j < b.len() {
        if comparable && i < a.len() && j < b.len() && a[i] == b[j] {
            lines.push(format!("  {}", a[i]));
            (i, j) = (i + 1, j + 1);
        } else if i < a.len()
            && (j == b.len()
                || !comparable
                || shared[(i + 1) * width + j] >= shared[i * width + j + 1])
        {
            lines.push(format!("- {}", a[i]));
            i += 1;
        } else {
            lines.push(format!("+ {}", b[j]));
            j += 1;
        }
    }
    lines.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::TestFolder;

    #[test]
    fn marks_only_what_changed() {
        assert_eq!(diff_lines("a\nb\nc", "a\nX\nY\nc"), "  a\n- b\n+ X\n+ Y\n  c");
        assert_eq!(diff_lines("a\na", "a"), "  a\n- a");
        assert_eq!(diff_lines("", "a"), "+ a");
        // Two changes apart: what sits between them did not change.
        assert_eq!(
            diff_lines("a\nsum\nb\n}\nc\nfix\nd", "a\nSUM\nb\n}\nc\nFIX\nd"),
            "  a\n- sum\n+ SUM\n  b\n  }\n  c\n- fix\n+ FIX\n  d"
        );
        // Too big to compare: whole, never cut.
        let huge = diff_lines(&"x\n".repeat(1001), &"x\n".repeat(1000));
        assert_eq!((huge.lines().count(), huge.matches("- x").count()), (2001, 1001));
    }

    #[test]
    fn a_denial_is_recognized_when_it_comes_back() {
        let asked = format!("{DENIED}{ASKS}No");
        assert_eq!(denial(&asked), Some((Denier::Person, "No")));
        assert_eq!(denial(DENIED), Some((Denier::Person, "")));
        assert_eq!(denial(EXPIRED), Some((Denier::Time, "")));
        assert_eq!(denial("Exit code 1"), None);
    }

    #[test]
    fn what_ran_out_of_time_is_denied_and_no_longer_waits() {
        let run = TestFolder::new();
        fs::create_dir_all(folder(&run)).unwrap();
        for (deadline, is_gone) in [(Duration::ZERO, false), (Duration::from_secs(60), true)] {
            let answer = ask(&run, deadline, b"{}", || is_gone).unwrap();
            assert!(matches!(answer, Answer::Denied(why) if why == EXPIRED));
            assert!(pending(&run).is_none(), "the next one would stay hidden behind it");
        }
    }

    #[test]
    fn an_answer_that_comes_late_is_refused() {
        let run = TestFolder::new();
        fs::create_dir_all(folder(&run)).unwrap();
        ask(&run, Duration::ZERO, b"{}", || false).unwrap();
        let file = fs::read_dir(folder(&run)).unwrap().flatten().next().unwrap().file_name();
        let id = file.to_str().unwrap().split('.').next().unwrap().to_owned();
        assert_eq!(answer(&run, &id, true, None).unwrap_err().reason, Reason::RequestGone);
    }
}
