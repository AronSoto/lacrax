//! What failed, in `logs/lacrax.log`: the installed app has no console to say it in.

use super::lock;
use std::{
    collections::HashMap,
    fs::{self, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
    time::{Duration, Instant},
};

/// Past this the file starts again, and the one before it stays next to it.
const FULL: u64 = 1024 * 1024;
/// The watcher looks several times a second: what goes on failing is said once in a while.
const AGAIN: Duration = Duration::from_secs(300);

pub(crate) struct Log {
    file: PathBuf,
    said: Mutex<HashMap<String, Instant>>,
}

impl Log {
    pub(crate) fn new(home: &Path) -> Self {
        Self { file: home.join("logs").join("lacrax.log"), said: Mutex::default() }
    }

    /// Returns false when it said the same thing a moment ago.
    pub(crate) fn write(&self, what: &str) -> bool {
        {
            let mut said = lock(&self.said);
            said.retain(|_, at| at.elapsed() < AGAIN);
            if said.contains_key(what) {
                return false;
            }
            said.insert(what.to_owned(), Instant::now());
        }
        // If the disk is what fails, there is nowhere left to say it.
        let _ = self.append(&format!("{} {what}\n", time::OffsetDateTime::now_utc()));
        true
    }

    /// The last failures, as "2026-12-24 18:02 GitFailed". What does not read as one is left out.
    pub(crate) fn last(&self, most: usize) -> Vec<String> {
        let text = fs::read_to_string(&self.file).unwrap_or_default();
        let all: Vec<_> = text.lines().filter_map(kind).collect();
        all[all.len().saturating_sub(most)..].to_vec()
    }

    fn append(&self, line: &str) -> std::io::Result<()> {
        if let Some(folder) = self.file.parent() {
            fs::create_dir_all(folder)?;
        }
        if self.file.metadata().is_ok_and(|m| m.len() > FULL) {
            fs::rename(&self.file, self.file.with_extension("old.log"))?;
        }
        let mut f = OpenOptions::new().create(true).append(true).open(&self.file)?;
        f.write_all(line.as_bytes())
    }
}

/// "date time offset what: Reason, detail". A detail can bring lines of its own, with anything.
fn kind(line: &str) -> Option<String> {
    let [date, time, offset, rest] = line.splitn(4, ' ').collect::<Vec<_>>().try_into().ok()?;
    let is_date = date.len() == 10 && date.chars().all(|c| c.is_ascii_digit() || c == '-');
    let hour = time.get(..5).filter(|h| h.chars().all(|c| c.is_ascii_digit() || c == ':'))?;
    // Of a copy that something has open, what follows is free text and not the name of a problem.
    let (what, said) = rest.split_once(": ")?;
    let (reason, _) = said.split_once(',').filter(|_| !what.starts_with("copy of"))?;
    let is_name = !reason.is_empty() && reason.chars().all(|c| c.is_ascii_alphabetic());
    (is_date && offset.starts_with('+') && is_name).then(|| format!("{date} {hour} {reason}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::TestFolder;

    #[test]
    fn what_goes_on_failing_is_said_once_and_the_file_never_grows_without_end() {
        let home = TestFolder::new();
        let log = Log::new(&home);
        assert!(log.write("the disk is full"));
        assert!(!log.write("the disk is full"));
        assert!(log.write("git is missing"));
        let text = fs::read_to_string(&log.file).unwrap();
        assert_eq!(text.lines().count(), 2, "{text}");
        assert!(text.starts_with("20") && text.contains(" the disk is full\n"), "{text}");

        fs::write(&log.file, "x".repeat(FULL as usize + 1)).unwrap();
        log.write("one more");
        assert_eq!(fs::read_to_string(&log.file).unwrap().lines().count(), 1);
        assert!(log.file.with_extension("old.log").exists());
    }
}
