//! A Claude that is asked for no turn: it answers what it knows, and leaves no history.

use super::command;
use crate::common::{Reason, Res};
use serde_json::Value;
use std::{
    io::{BufRead, BufReader, Write},
    path::Path,
    process::{Child, ChildStdin, Stdio},
    sync::mpsc::{self, Receiver},
    thread,
    time::{Duration, Instant},
};

const PATIENCE: Duration = Duration::from_secs(30);

pub(super) struct Control {
    child: Child,
    input: Option<ChildStdin>,
    told: Receiver<Value>,
    until: Instant,
}

impl Control {
    /// With none of the hooks nor the servers of the person: nothing of it runs on its own.
    pub(super) fn open(claude: &Path, folder: &Path, more: &[&str]) -> Res<Self> {
        let mut child = command(claude)
            .args(["-p", "--input-format", "stream-json", "--output-format", "stream-json"])
            .args(["--verbose", "--no-session-persistence", "--strict-mcp-config"])
            .args(["--settings", r#"{"disableAllHooks":true}"#])
            .args(more)
            .current_dir(folder)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| Reason::ClaudeNotOpened.with(e))?;
        let (input, answers) = (child.stdin.take(), child.stdout.take());
        let (tell, told) = mpsc::channel();
        thread::spawn(move || {
            for line in
                answers.into_iter().flat_map(|a| BufReader::new(a).lines()).map_while(Result::ok)
            {
                if serde_json::from_str::<Value>(&line).is_ok_and(|v| tell.send(v).is_err()) {
                    break;
                }
            }
        });
        Ok(Self { child, input, told, until: Instant::now() + PATIENCE })
    }

    pub(super) fn say(&mut self, message: &Value) {
        if let Some(input) = &mut self.input {
            // If it has just left, whoever reads its answers finds out.
            let _ = writeln!(input, "{message}");
        }
    }

    /// Nothing: it left, or it has been too long.
    pub(super) fn next(&self) -> Option<Value> {
        self.told.recv_timeout(self.until.saturating_duration_since(Instant::now())).ok()
    }
}

impl Drop for Control {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
