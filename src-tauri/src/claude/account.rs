//! Whose Claude it is, its models and what is left of the plan: it says so without spending any.

use super::command;
use crate::{Res, problem::Reason};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    io::{BufRead, BufReader, Write},
    path::Path,
    process::Stdio,
    sync::mpsc,
    thread,
    time::{Duration, Instant},
};
use time::{OffsetDateTime, format_description::well_known::Rfc3339};

const PATIENCE: Duration = Duration::from_secs(30);

#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Account {
    pub signed_in: bool,
    pub email: String,
    /// "Max", "Team"... Empty when it pays by use.
    pub plan: String,
    pub models: Vec<Model>,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Model {
    /// What it is asked for by: "opus".
    pub id: String,
    pub name: String,
    /// What Claude Code says of it, in English.
    pub note: String,
    pub efforts: Vec<String>,
}

/// One of the windows of the plan.
#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Limit {
    /// "session", "weekly_all" or whatever Claude adds.
    pub kind: String,
    /// When it is only of one model, which.
    pub scope: String,
    /// From 0 to 100.
    pub used: f64,
    /// In milliseconds, or 0 if it was not said.
    pub resets_at: i64,
}

impl Limit {
    pub fn new(kind: &str, used: f64, resets_at: i64) -> Self {
        Self { kind: kind.into(), used, resets_at, ..Default::default() }
    }
}

/// An answer of a task tells some of the windows: the rest stay as they were.
pub fn merge_limits(known: Vec<Limit>, fresh: Vec<Limit>) -> Vec<Limit> {
    let is_old = |l: &Limit| !fresh.iter().any(|f| f.kind == l.kind && f.scope == l.scope);
    let rest: Vec<_> = known.into_iter().filter(is_old).collect();
    fresh.into_iter().chain(rest).collect()
}

fn text(v: &Value, key: &str) -> String {
    v[key].as_str().unwrap_or_default().to_owned()
}

fn read_model(v: &Value) -> Model {
    let efforts = v["supportedEffortLevels"].as_array().into_iter().flatten();
    Model {
        id: text(v, "value"),
        name: text(v, "displayName"),
        note: text(v, "description"),
        efforts: efforts.filter_map(|e| e.as_str().map(str::to_owned)).collect(),
    }
}

fn read_account(answer: &Value) -> Account {
    let a = &answer["account"];
    let models: Vec<_> =
        answer["models"].as_array().into_iter().flatten().map(read_model).collect();
    // "opus" is always the newest Opus: the older ones, by their whole name, would only confuse.
    let is_current = |m: &&Model| m.id != "default" && !m.id.starts_with("claude-");
    let current: Vec<_> = models.iter().filter(is_current).cloned().collect();
    let says = |key: &str, what: &str| a[key].as_str() == Some(what);
    // Only when Claude says it: a new way of naming the account is not a reason to sign in again.
    let signed_out = says("tokenSource", "none")
        && !a["email"].is_string()
        && (a["apiKeySource"].is_null() || says("apiKeySource", "none"))
        && (a["apiProvider"].is_null() || says("apiProvider", "firstParty"));
    let plan = text(a, "subscriptionType");
    Account {
        signed_in: !signed_out,
        email: text(a, "email"),
        plan: plan.strip_prefix("Claude ").unwrap_or(&plan).to_owned(),
        models: if current.is_empty() { models } else { current },
    }
}

fn read_limits(report: &Value) -> Vec<Limit> {
    let limits = report["rate_limits"]["limits"].as_array().into_iter().flatten();
    let moment = |v: &Value| {
        let at = OffsetDateTime::parse(v["resets_at"].as_str()?, &Rfc3339).ok()?;
        i64::try_from(at.unix_timestamp_nanos() / 1_000_000).ok()
    };
    limits
        .filter_map(|v| {
            Some(Limit {
                kind: v["kind"].as_str()?.into(),
                scope: text(&v["scope"]["model"], "display_name"),
                used: v["percent"].as_f64()?,
                resets_at: moment(v).unwrap_or(0),
            })
        })
        .collect()
}

/// Opens a Claude that is asked for nothing: no turn, no history, and none of its hooks.
pub fn account(claude: &Path, folder: &Path) -> Res<(Account, Vec<Limit>)> {
    let mut child = command(claude)
        .args(["-p", "--input-format", "stream-json", "--output-format", "stream-json"])
        .args(["--verbose", "--no-session-persistence", "--strict-mcp-config"])
        .args(["--settings", r#"{"disableAllHooks":true}"#])
        .current_dir(folder)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| Reason::ClaudeNotOpened.with(e))?;
    let (mut ask, answers) = (child.stdin.take(), child.stdout.take());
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
    let mut say = |v: Value| ask.as_mut().map(|a| writeln!(a, "{v}"));
    say(
        json!({"type": "control_request", "request_id": "account", "request": {"subtype": "initialize"}}),
    );
    let (mut account, mut limits) = (None, Vec::new());
    let until = Instant::now() + PATIENCE;
    while let Ok(v) = told.recv_timeout(until.saturating_duration_since(Instant::now())) {
        match v["type"].as_str() {
            Some("control_response") if v["response"]["subtype"] != "success" => break,
            Some("control_response") => {
                account = Some(read_account(&v["response"]["response"]));
                say(json!({"type": "user", "session_id": "", "parent_tool_use_id": null,
                    "message": {"role": "user", "content": "/usage"}}));
            }
            Some("assistant") => limits.extend(read_limits(&v["usage_report"])),
            Some("result") => break,
            _ => {}
        }
    }
    let _ = child.kill();
    let _ = child.wait();
    account.map(|a| (a, limits)).ok_or(Reason::ClaudeSilent.into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_account_with_its_plan_and_only_the_newest_models() {
        let a = read_account(&json!({
            "account": {"email": "a@b.c", "subscriptionType": "Claude Team", "apiProvider": "firstParty"},
            "models": [
                {"value": "default", "displayName": "Default (recommended)"},
                {"value": "opus", "displayName": "Opus 5.5", "description": "Best", "supportedEffortLevels": ["low", "max"]},
                {"value": "haiku", "displayName": "Haiku 4.5"},
                {"value": "claude-opus-4-8", "displayName": "Opus 4.8"},
            ],
        }));
        assert_eq!((a.signed_in, a.email.as_str(), a.plan.as_str()), (true, "a@b.c", "Team"));
        assert_eq!(
            a.models.iter().map(|m| m.name.as_str()).collect::<Vec<_>>(),
            ["Opus 5.5", "Haiku 4.5"]
        );
        assert_eq!(a.models[0].efforts, ["low", "max"]);
        assert!(a.models[1].efforts.is_empty());
    }

    #[test]
    fn without_a_session_it_says_so_and_with_a_key_there_is_no_plan() {
        let of = |account: Value| read_account(&json!({ "account": account }));
        assert!(!of(json!({"tokenSource": "none", "apiProvider": "firstParty"})).signed_in);
        // Another way of naming it is not a reason to ask for a sign-in.
        assert!(of(Value::Null).signed_in);
        assert!(of(json!({"tokenSource": "something new"})).signed_in);
        let key = of(json!({"tokenSource": "none", "apiKeySource": "ANTHROPIC_API_KEY"}));
        assert!(key.signed_in && key.plan.is_empty());
        assert!(of(json!({"tokenSource": "none", "apiProvider": "bedrock"})).signed_in);
    }

    #[test]
    fn the_windows_of_the_plan_as_claude_sends_them() {
        let limits = read_limits(&json!({"rate_limits": {"limits": [
            {"kind": "session", "percent": 15, "resets_at": "2026-12-24T01:00:00+00:00", "scope": null},
            {"kind": "weekly_scoped", "percent": 3.5, "resets_at": null, "scope": {"model": {"display_name": "Opus"}}},
            {"kind": "without a figure"},
        ]}}));
        let weekly = Limit { scope: "Opus".into(), ..Limit::new("weekly_scoped", 3.5, 0) };
        assert_eq!(limits, [Limit::new("session", 15.0, 1_798_074_000_000), weekly]);
        assert!(read_limits(&json!({"rate_limits": null})).is_empty());
    }

    #[test]
    fn an_answer_of_a_task_only_changes_the_windows_it_tells() {
        let known = vec![Limit::new("session", 1.0, 1), Limit::new("weekly_scoped", 2.0, 2)];
        let after = merge_limits(known, vec![Limit::new("session", 9.0, 3)]);
        assert_eq!(after, [Limit::new("session", 9.0, 3), Limit::new("weekly_scoped", 2.0, 2)]);
    }
}
