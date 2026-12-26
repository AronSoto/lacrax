//! A conversation with `codex app-server`: one JSON message per line, through its input and output.

use super::cli::command;
use crate::common::{Problem, Reason, Res, lock};
use serde_json::{Value, json};
use std::{
    collections::VecDeque,
    io::{BufRead, BufReader, Write},
    path::Path,
    process::{Child, ChildStdin, Stdio},
    sync::{
        Arc, Mutex,
        mpsc::{self, Receiver},
    },
    thread,
    time::{Duration, Instant},
};

const PATIENCE: Duration = Duration::from_secs(30);

/// Several threads can speak to it: each one that waits for a permission.
#[derive(Clone)]
pub(super) struct Input(Arc<Mutex<Option<ChildStdin>>>);

impl Input {
    pub(super) fn say(&self, message: &Value) {
        if let Some(input) = lock(&self.0).as_mut() {
            // If it has just left, whoever reads its answers finds out.
            let _ = writeln!(input, "{message}");
        }
    }
}

pub(super) struct Server {
    child: Child,
    pub input: Input,
    told: Receiver<Value>,
    /// What it said while something else was expected.
    earlier: VecDeque<Value>,
    asked: u64,
}

impl Server {
    pub(super) fn open(codex: &Path, folder: &Path, errors: Stdio) -> Res<Self> {
        let mut child = command(codex)
            .arg("app-server")
            .current_dir(folder)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(errors)
            .spawn()
            .map_err(|e| Reason::CodexNotOpened.with(e))?;
        let input = Input(Arc::new(Mutex::new(child.stdin.take())));
        let (tell, told) = mpsc::channel();
        let answers = child.stdout.take();
        thread::spawn(move || {
            for line in answers.into_iter().flat_map(|a| BufReader::new(a).split(b'\n')) {
                let Ok(line) = line else { break };
                if serde_json::from_slice(&line).is_ok_and(|v: Value| tell.send(v).is_err()) {
                    break;
                }
            }
        });
        let mut server = Self { child, input, told, earlier: VecDeque::new(), asked: 0 };
        let who =
            json!({"name": "lacrax", "title": "Lacrax", "version": env!("CARGO_PKG_VERSION")});
        server.ask("initialize", json!({"clientInfo": who}))?;
        server.input.say(&json!({"method": "initialized"}));
        Ok(server)
    }

    pub(super) fn ask(&mut self, method: &str, params: Value) -> Res<Value> {
        self.asked += 1;
        self.input.say(&json!({"id": self.asked, "method": method, "params": params}));
        let until = Instant::now() + PATIENCE;
        loop {
            let left = until.saturating_duration_since(Instant::now());
            let m = self.told.recv_timeout(left).map_err(|_| Problem::from(Reason::CodexSilent))?;
            if m["method"].is_string() || m["id"] != self.asked {
                self.earlier.push_back(m);
            } else if m["error"].is_object() {
                let said = m["error"]["message"].as_str().unwrap_or_default();
                return Err(Reason::CodexError.with(said));
            } else {
                return Ok(m["result"].clone());
            }
        }
    }

    /// The same as `next`, for what is not worth a long wait.
    pub(super) fn next_soon(&mut self) -> Option<Value> {
        self.earlier.pop_front().or_else(|| self.told.recv_timeout(PATIENCE).ok())
    }

    /// Waits for what it says next, however long. Nothing: it left.
    pub(super) fn next(&mut self) -> Option<Value> {
        self.earlier.pop_front().or_else(|| self.told.recv().ok())
    }
}

/// Without its input it leaves on its own, and with it whatever it was running.
impl Drop for Server {
    fn drop(&mut self) {
        lock(&self.input.0).take();
        for _ in 0..50 {
            if !matches!(self.child.try_wait(), Ok(None)) {
                return;
            }
            thread::sleep(Duration::from_millis(100));
        }
        let _ = self.child.kill();
    }
}
