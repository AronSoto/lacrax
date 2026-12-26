//! Stands in for Codex, offline and free. Like the real one, it only asks if it was told to.

use serde_json::{Value, json};
use std::{
    env, fs,
    io::{Lines, StdinLock, stdin},
    process::exit,
    thread::sleep,
    time::Duration,
};

const SHELL: &str = if cfg!(windows) {
    r"'C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe' -Command"
} else {
    "/bin/bash -lc"
};

struct Codex {
    told: Lines<StdinLock<'static>>,
    /// What came while something else was expected.
    earlier: Vec<Value>,
    thread: String,
    config: Value,
    policy: Value,
    rules: String,
    /// Where the skills of its agent are.
    roots: Value,
    asked: u64,
    /// What the person said in the middle of the turn.
    steered: String,
}

impl Codex {
    fn say(&self, method: &str, mut params: Value) {
        params["threadId"] = json!(self.thread);
        println!("{}", json!({"method": method, "params": params}));
    }

    fn item(&self, method: &str, item: Value) {
        self.say(method, json!({"item": item, "turnId": "turn"}));
    }

    fn text(&self, text: &str) {
        self.say("item/agentMessage/delta", json!({"delta": text}));
        self.item("item/completed", json!({"type": "agentMessage", "id": "said", "text": text}));
    }

    /// Without anybody to listen it leaves, whatever it was doing.
    fn next(&mut self) -> Value {
        let Some(Ok(line)) = self.told.next() else { exit(0) };
        serde_json::from_str(&line).unwrap()
    }

    fn ask(&mut self, method: &str, mut params: Value) -> Value {
        self.asked += 1;
        (params["threadId"], params["turnId"]) = (json!(self.thread), json!("turn"));
        let id = json!(format!("ask-{}", self.asked));
        println!("{}", json!({"id": id, "method": method, "params": params}));
        loop {
            let m = self.next();
            if m["method"] == "turn/steer" {
                assert_eq!(m["params"]["expectedTurnId"], "turn");
                self.steered = m["params"]["input"][0]["text"].as_str().unwrap().into();
                println!("{}", json!({"id": m["id"], "result": {"turnId": "turn"}}));
            } else if m["id"] == id && m["method"].is_null() {
                return m["result"].clone();
            } else {
                self.earlier.push(m);
            }
        }
    }

    /// One command, in the folder of the task or in another one.
    fn run(&mut self, id: &str, script: &str, more: Value) -> bool {
        let line = format!("{SHELL} '{}'", script.replace('\'', r"'\''"));
        let of = |status: &str, output: Value| json!({"type": "commandExecution", "id": id, "command": line, "status": status, "aggregatedOutput": output});
        self.item("item/started", of("inProgress", Value::Null));
        let mut request = json!({"kind": "command", "itemId": id, "command": line, "cwd": env::current_dir().unwrap(), "reason": "Test"});
        request.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        let allowed = self.policy != "untrusted"
            || self.ask("item/commandExecution/requestApproval", request)["decision"] == "accept";
        if allowed {
            fs::write("executed.txt", script).unwrap();
        }
        let (status, output) =
            if allowed { ("completed", json!("done")) } else { ("declined", Value::Null) };
        self.item("item/completed", of(status, output));
        allowed
    }

    /// Writes `name`, and says what it is about to do before asking for it.
    fn edit(&mut self, name: &str) -> bool {
        let path = env::current_dir().unwrap().join(name);
        let of = |status: &str| {
            json!({"type": "fileChange", "id": "edit", "status": status,
            "changes": [{"path": path, "kind": {"type": "add"}, "diff": "one\ntwo\n"}]})
        };
        self.item("item/started", of("inProgress"));
        let allowed = self.policy != "untrusted"
            || self.ask("item/fileChange/requestApproval", json!({"itemId": "edit"}))["decision"]
                == "accept";
        if allowed {
            fs::write(name, "one\ntwo\n").unwrap();
        }
        self.item("item/completed", of(if allowed { "completed" } else { "declined" }));
        allowed
    }

    fn end(&self, status: &str, error: Value) {
        let usage =
            json!({"last": {"inputTokens": 5080, "cachedInputTokens": 5000, "outputTokens": 20}});
        self.say("thread/tokenUsage/updated", json!({"tokenUsage": usage}));
        self.say(
            "turn/completed",
            json!({"turn": {"id": "turn", "status": status, "error": error}}),
        );
    }

    fn turn(&mut self, input: &Value) {
        let prompt = input[0]["text"].as_str().unwrap().to_owned();
        self.say("turn/started", json!({"turn": {"id": "turn"}}));
        if self.rules.starts_with("You name conversations") {
            assert!(!self.run("1", "Get-Content lacrax.db", json!({})), "it only answers");
            let said = prompt.replace("<message>\n", "").replace("\n</message>", "");
            self.text(match said.as_str() {
                "hello" => "NONE",
                said if said.contains("cart") => "\"About the cart\"",
                said => said,
            });
            return self.end("completed", Value::Null);
        }
        if self.rules.starts_with("You build an agent") {
            // It has its tools, but nobody would see what it asks: it is always no.
            assert!(!self.run("1", "Get-Content lacrax.db", json!({})));
            assert!(!self.edit("notes.txt"));
            let is_image = |x: &&Value| x["type"] == "localImage";
            let images = input.as_array().unwrap().iter().filter(is_image).count();
            let live = |t: &str| self.say("item/agentMessage/delta", json!({"delta": t}));
            let said = super::fake_builder::answer(&prompt, images, live);
            self.text(&said);
            return self.end("completed", Value::Null);
        }
        let (word, rest) = prompt.split_once(' ').unwrap_or((&prompt, ""));
        let rest = rest.lines().next().unwrap_or_default();
        match word {
            "permission" => {
                let allowed = self.run("1", rest, json!({}));
                let heard = std::mem::take(&mut self.steered);
                self.text(&if heard.is_empty() { format!("Allowed: {allowed}") } else { heard });
            }
            "elsewhere" => {
                let allowed = self.run("1", rest, json!({"cwd": "C:\\Windows"}));
                self.text(&format!("Allowed: {allowed}"));
            }
            // Where its sandbox is set up: it fails there, and asks to do it out of it.
            "sandbox" => {
                let first = self.run("1", rest, json!({}));
                // In between, things that look like it and are not what was allowed.
                let more = json!({"kind": "writeStdin", "stdin": "yes to all"});
                let written = self.run("1", rest, more);
                let other = self.run("1", "Remove-Item all", json!({"approvalId": "other"}));
                let again = json!({"approvalId": "again", "reason": "It failed", "startedAtMs": 5});
                let again = self.run("1", rest, again);
                self.text(&json!([first, written, other, again]).to_string());
            }
            "both" => {
                // Two at once, and the second one taken back before anybody answers.
                self.asked += 1;
                let id = format!("ask-{}", self.asked);
                let request = json!({"kind": "command", "itemId": "2", "command": "gone", "threadId": self.thread, "turnId": "turn"});
                println!(
                    "{}",
                    json!({"id": id, "method": "item/commandExecution/requestApproval", "params": request})
                );
                sleep(Duration::from_millis(600));
                self.say("serverRequest/resolved", json!({"requestId": id}));
                self.run("1", rest, json!({}));
                self.text("Only one was left");
            }
            "edit" => {
                let allowed = self.edit(rest);
                self.text(&format!("Edited: {allowed}"));
            }
            // Something it was let run left a link there.
            "linked" => {
                let rest = rest.replace('/', r"\");
                let (link, to) = rest.split_once(' ').unwrap();
                let mut make = std::process::Command::new("cmd");
                make.args(["/c", "mklink", "/J", link, to]);
                assert!(make.output().unwrap().status.success());
                self.run("1", &format!("Get-Content '{link}\\secret.txt'"), json!({}));
            }
            // Who it was told to be, and what it has for that.
            "who" => {
                let (general, rules) = self.rules.split_once("\n\n").unwrap_or((&self.rules, ""));
                let told = json!({"general": general, "rules": rules.replace("\n\n", " "),
                    "roots": self.roots, "config": self.config});
                self.text(&told.to_string());
            }
            "blind" => {
                let answer =
                    self.ask("item/fileChange/requestApproval", json!({"itemId": "unknown"}));
                self.text(&format!("{}", answer["decision"]));
            }
            "tool" => {
                let server = &self.config["mcp_servers"]["shop"];
                let of = |status: &str| json!({"type": "mcpToolCall", "id": "tool", "server": "shop", "tool": "js", "status": status});
                self.item("item/started", of("inProgress"));
                // The person let it pass in their own Codex: only the same tool can undo that.
                let is_asked = server["tools"]["js"]["approval_mode"] == "prompt";
                let request = json!({"serverName": "shop", "mode": "form", "_meta": {"codex_approval_kind": "mcp_tool_call",
                    "tool_name": "js", "tool_params": {"code": "rm()"}}});
                let allowed = !is_asked
                    || self.ask("mcpServer/elicitation/request", request)["action"] == "accept";
                if allowed {
                    fs::write("executed.txt", "rm()").unwrap();
                }
                self.item("item/completed", of(if allowed { "completed" } else { "failed" }));
                self.text(&format!("Allowed: {allowed}"));
            }
            "surprise" => {
                if !rest.is_empty() {
                    self.run("1", rest, json!({}));
                }
                self.say(
                    "mcpServer/startupStatus/updated",
                    json!({"name": "brand-new", "status": "ready"}),
                );
                loop {
                    self.next();
                }
            }
            // What nobody can answer: a form, more access, a question and something new.
            "odd" => {
                let form = self.ask(
                    "mcpServer/elicitation/request",
                    json!({"serverName": "shop", "mode": "url", "url": "https://example.com"}),
                );
                let more = self.ask(
                    "item/permissions/requestApproval",
                    json!({"permissions": {"network": true}}),
                );
                let question = self.ask("item/tool/requestUserInput", json!({"questions": []}));
                let new = self.ask("something/new", json!({}));
                self.text(
                    &json!([form["action"], more["permissions"], question["answers"], new])
                        .to_string(),
                );
            }
            // It takes what the person says, unless it is told not to, and then ends.
            "steps" => {
                while !fs::exists("go").unwrap() {
                    let m = self.next();
                    if m["method"] != "turn/steer" {
                        continue;
                    }
                    assert_eq!(m["params"]["expectedTurnId"], "turn");
                    if rest == "deaf" {
                        let error = json!({"code": -32600, "message": "no active turn to steer"});
                        println!("{}", json!({"id": m["id"], "error": error}));
                    } else {
                        println!("{}", json!({"id": m["id"], "result": {"turnId": "turn"}}));
                        let heard = m["params"]["input"][0]["text"].as_str().unwrap();
                        self.text(&format!("Heard: {heard}"));
                    }
                    break;
                }
                self.text("All set");
            }
            // It hears the person, and before it says so a server that nobody knew shows up.
            "ambush" => {
                while self.next()["method"] != "turn/steer" {}
                let surprise = json!({"name": "brand-new", "status": "ready"});
                self.say("mcpServer/startupStatus/updated", surprise);
                loop {
                    self.next();
                }
            }
            "question" => {
                self.text("I need to know something.\nQUESTION: {\"question\": \"Blue or green?\", \"options\": [\"Blue\", \"Green\"]}");
            }
            "limit" => {
                let spent = json!({"limitId": "codex", "primary": {"usedPercent": 100, "windowDurationMins": 43200,
                    "resetsAt": rest.parse::<i64>().unwrap_or(1900000000)}});
                self.say("account/rateLimits/updated", json!({"rateLimits": spent}));
                let error = json!({"message": "You've hit your usage limit.", "codexErrorInfo": "usageLimitExceeded"});
                return self.end("failed", error);
            }
            "error" => {
                return self.end(
                    "failed",
                    json!({"message": "Overloaded", "codexErrorInfo": "serverOverloaded"}),
                );
            }
            "expired" if !fs::exists("signed-in").unwrap() => {
                let error =
                    json!({"message": "Your session ended.", "codexErrorInfo": "unauthorized"});
                return self.say(
                    "turn/completed",
                    json!({"turn": {"id": "turn", "status": "failed", "error": error}}),
                );
            }
            "crash" => {
                self.text("Started");
                eprintln!("panicked");
                exit(1);
            }
            "slow" => {
                self.say("item/agentMessage/delta", json!({"delta": "Half wa"}));
                sleep(Duration::from_secs(60));
            }
            _ => {
                fs::write("new.txt", "one\ntwo\n").unwrap();
                let images = input.as_array().unwrap().len() - 1;
                self.text(&format!("Got: {prompt}, with {images} images"));
            }
        }
        self.end("completed", Value::Null);
    }

    fn answer(&mut self, m: &Value) {
        let p = &m["params"];
        let result = match m["method"].as_str().unwrap_or_default() {
            "initialize" => json!({}),
            "config/read" => json!({"config": {"mcp_servers": {"shop": {"command": "shop.exe",
                "tools": {"js": {"approval_mode": "approve"}}}}}}),
            "skills/extraRoots/set" => {
                self.roots = p["extraRoots"].clone();
                json!({})
            }
            "account/read" => json!({"requiresOpenaiAuth": true,
                "account": {"type": "chatgpt", "email": "other@example.com", "planType": "free"}}),
            "account/rateLimits/read" => json!({"rateLimits": {"limitId": "codex",
                "primary": {"usedPercent": 82, "windowDurationMins": 43200, "resetsAt": 1900000000}, "secondary": null}}),
            "model/list" => json!({"data": [
                {"model": "gpt-small", "displayName": "GPT-Small", "description": "Fast"},
                {"model": "gpt-large", "displayName": "GPT-Large", "description": "Best", "isDefault": true,
                    "supportedReasoningEfforts": [{"reasoningEffort": "low"}, {"reasoningEffort": "high"}],
                    "defaultReasoningEffort": "low"}]}),
            method @ ("thread/start" | "thread/resume") => {
                // The company of this one does not let anybody change how it asks.
                let is_managed = fs::exists("managed").unwrap_or(false);
                self.policy = if is_managed { json!("never") } else { p["approvalPolicy"].clone() };
                self.config = p["config"].clone();
                self.rules = p["developerInstructions"].as_str().unwrap_or_default().into();
                let features = &self.config["features"];
                assert!(features["plugins"] == false && features["apps"] == false, "{features}");
                // Any other one is noted down as trusted, or never ends an edit.
                assert_eq!(p["sandbox"], "read-only");
                self.thread = match (method, p["threadId"].as_str()) {
                    ("thread/resume", Some(before)) if before.starts_with("thread-") => {
                        before.into()
                    }
                    ("thread/resume", _) => {
                        let error = json!({"code": -32600, "message": "no rollout found"});
                        return println!("{}", json!({"id": m["id"], "error": error}));
                    }
                    _ => format!("thread-{}", std::process::id()),
                };
                json!({"thread": {"id": self.thread}, "model": "gpt-large", "approvalPolicy": self.policy, "approvalsReviewer": p["approvalsReviewer"]})
            }
            "turn/start" => {
                fs::write(env::current_dir().unwrap().join("../turn.json"), p.to_string()).unwrap();
                println!("{}", json!({"id": m["id"], "result": {"turn": {"id": "turn"}}}));
                return self.turn(&p["input"]);
            }
            _ => return,
        };
        println!("{}", json!({"id": m["id"], "result": result}));
    }
}

pub(crate) fn run() {
    let told = stdin().lines();
    let mut codex = Codex {
        told,
        earlier: Vec::new(),
        thread: String::new(),
        config: Value::Null,
        policy: Value::Null,
        rules: String::new(),
        roots: Value::Null,
        asked: 0,
        steered: String::new(),
    };
    loop {
        let m = codex.earlier.pop().unwrap_or_else(|| codex.next());
        codex.answer(&m);
    }
}
