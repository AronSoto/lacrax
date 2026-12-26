//! Stands in for Claude Code, offline and free: the first word of the prompt says what it does.

mod fake_builder;
mod fake_codex;
mod fake_gh;

use serde_json::{Value, json};
use std::{
    env, fs,
    io::{Read, Write},
    path::Path,
    process::{Command, Stdio, exit},
    thread::sleep,
    time::Duration,
};

fn say(v: Value) {
    println!("{v}");
}

fn text(t: &str) {
    say(
        json!({"type": "assistant", "parent_tool_use_id": null, "message": {"content": [{"type": "text", "text": t}]}}),
    );
}

fn finish(t: &str, error: bool) {
    say(json!({"type": "rate_limit_event", "rate_limit_info": {"unifiedWindows": {
        "five_hour": {"utilization": 0.55, "resetsAt": 1797978000}, "seven_day": {"utilization": 0.29, "resetsAt": 1798434000}}}}));
    say(json!({"type": "result", "subtype": "success", "is_error": error, "result": t,
        "usage": {"input_tokens": 10, "cache_creation_input_tokens": 80, "cache_read_input_tokens": 5000, "output_tokens": 10}}));
}

/// Runs a hook as Claude does: what happened on stdin, and what it says on stdout.
fn run_hook(settings: &str, name: &str, event: Value) -> Value {
    let a: Value = serde_json::from_str(&fs::read_to_string(settings).unwrap()).unwrap();
    let hook = a["hooks"][name][0]["hooks"][0]["command"].as_str().unwrap();
    let p: Vec<&str> = hook.split('"').collect(); // "exe" permission "run" seconds
    let mut h = Command::new(p[1])
        .args([p[2], p[3], p[4]].map(str::trim).into_iter().filter(|a| !a.is_empty()))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    h.stdin.take().unwrap().write_all(event.to_string().as_bytes()).unwrap();
    let said = h.wait_with_output().unwrap().stdout;
    let s: Value = serde_json::from_slice(&said).unwrap_or_default();
    s["hookSpecificOutput"].clone()
}

fn ask_permission(settings: &str, command: &str) -> Value {
    let e = json!({"tool_name": "Bash", "tool_input": {"command": command, "description": "Test"}});
    run_hook(settings, "PermissionRequest", e)["decision"].clone()
}

fn wait_for_the_test() {
    while !Path::new("go").exists() {
        sleep(Duration::from_millis(20));
    }
}

/// Asked for no turn: who it is, and what is left of its plan.
fn tell_the_account() {
    for line in std::io::stdin().lines().map_while(Result::ok) {
        let asked: Value = serde_json::from_str(&line).unwrap();
        if asked["request"]["subtype"] == "generate_session_title" {
            // As the real one: of a greeting there is nothing to tell yet.
            let about = asked["request"]["description"].as_str().unwrap();
            // The rest keep their words: the journeys of the window look for them.
            let start = if about.starts_with("hello") { "About " } else { "" };
            let title = (about != "hello").then(|| format!("{start}{}", about.replace('\n', " ")));
            if Path::new("offline").exists() {
                exit(1);
            }
            say(json!({"type": "control_response", "response": {"subtype": "success",
                "request_id": asked["request_id"], "response": {"title": title}}}));
        } else if asked["type"] == "control_request" {
            say(
                json!({"type": "control_response", "response": {"subtype": "success", "response": {
                "account": {"email": "someone@example.com", "subscriptionType": "Claude Max", "apiProvider": "firstParty"},
                "models": [{"value": "opus", "displayName": "Opus 5.5", "description": "Best", "supportedEffortLevels": ["low", "high"]},
                    {"value": "haiku", "displayName": "Haiku 4.5", "description": "Fastest"}]}}}),
            );
        } else if Path::new("expired").exists() {
            // As the real one: it still says whose account it is, and nothing of its plan.
            say(
                json!({"type": "assistant", "message": {"content": []}, "usage_report": {"rate_limits": null}}),
            );
            say(json!({"type": "result", "subtype": "success", "is_error": false, "result": ""}));
        } else {
            say(
                json!({"type": "assistant", "message": {"content": []}, "usage_report": {"rate_limits": {"limits": [
                {"kind": "session", "percent": 20, "resets_at": "2027-01-01T00:00:00+00:00"},
                {"kind": "weekly_scoped", "percent": 5, "resets_at": null, "scope": {"model": {"display_name": "Opus"}}}]}}}),
            );
            say(json!({"type": "result", "subtype": "success", "is_error": false, "result": ""}));
        }
    }
}

fn main() {
    let args: Vec<String> = env::args().collect();
    if args.get(1).is_some_and(|a| a == "app-server") {
        return fake_codex::run();
    }
    // One program for the three: Claude Code is never asked for these.
    if args.get(1).is_some_and(|a| a == "api") || args.iter().any(|a| a == "--hostname") {
        return fake_gh::run(&args);
    }
    if args.iter().any(|a| a == "--version") {
        return println!("0.0.0 (fake Claude)");
    }
    if args.get(1).is_some_and(|a| a == "update") {
        if Path::new("offline").exists() {
            eprintln!("Unable to fetch latest version");
            exit(1);
        }
        return println!("Successfully updated");
    }
    let after_flag =
        |f: &str| args.iter().position(|a| a == f).and_then(|i| args.get(i + 1)).cloned();
    let builds = after_flag("--append-system-prompt-file").is_some();
    if !builds && args.iter().any(|a| a == "--input-format") {
        return tell_the_account();
    }
    let mut prompt = String::new();
    std::io::stdin().read_to_string(&mut prompt).unwrap();
    if after_flag("--tools").is_some_and(|tools| tools.is_empty()) {
        // Who builds an agent has nothing to act with, not even what the person has set up.
        let settings = fs::read_to_string(after_flag("--settings").unwrap()).unwrap();
        assert!(settings.contains("\"disableAllHooks\":true"), "{settings}");
        assert!(args.iter().any(|a| a == "--strict-mcp-config"));
        let rules = fs::read_to_string(after_flag("--append-system-prompt-file").unwrap()).unwrap();
        assert!(rules.contains("You build an agent"));
        // With images, it is all inside of one message.
        let message: Value = serde_json::from_str(&prompt).unwrap_or_default();
        let content = message["message"]["content"].as_array().cloned().unwrap_or_default();
        let images = content.iter().filter(|c| c["source"]["media_type"] == "image/png").count();
        let text = content.first().and_then(|c| c["text"].as_str()).unwrap_or(&prompt);
        let live = |t: &str| {
            say(
                json!({"type": "stream_event", "event": {"delta": {"type": "text_delta", "text": t}}}),
            );
        };
        return finish(&fake_builder::answer(text, images, live), false);
    }
    if prompt.starts_with("silent") {
        eprintln!("Invalid API key");
        exit(1);
    }
    say(
        json!({"type": "system", "subtype": "init", "model": "fake-claude-1", "session_id": after_flag("--session-id").or(after_flag("--resume"))}),
    );
    let word = prompt.split_whitespace().next().unwrap_or_default();
    match word {
        "permission" | "draft" | "later" => {
            if word == "draft" {
                fs::write("new.txt", "one\ntwo\n").unwrap();
            }
            // Works until the test says so, and only then asks
            if word == "later" {
                wait_for_the_test();
            }
            let command =
                prompt.split_once(' ').map_or("", |p| p.1).lines().next().unwrap_or_default();
            say(
                json!({"type": "assistant", "message": {"content": [{"type": "tool_use", "id": "t1", "name": "Bash", "input": {"command": command}}]}}),
            );
            let d = ask_permission(&after_flag("--settings").unwrap(), command);
            let allowed = d["behavior"] == "allow";
            if allowed {
                fs::write("executed.txt", d["updatedInput"]["command"].as_str().unwrap()).unwrap();
            }
            let r = if allowed { "done" } else { d["message"].as_str().unwrap() };
            say(
                json!({"type": "user", "message": {"content": [{"type": "tool_result", "tool_use_id": "t1", "is_error": !allowed, "content": r}]}}),
            );
            finish(if allowed { "Done" } else { "Could not" }, false);
        }
        // One step, and what the person wrote meanwhile. Its helper asks too, and hears nothing.
        "steps" => {
            say(
                json!({"type": "assistant", "message": {"content": [{"type": "tool_use", "id": "t1", "name": "Read", "input": {"file_path": "README.md"}}]}}),
            );
            wait_for_the_test();
            let settings = after_flag("--settings").unwrap();
            let helper = json!({"agent_id": "helper", "tool_calls": []});
            assert!(run_hook(&settings, "PostToolBatch", helper).is_null());
            say(
                json!({"type": "user", "message": {"content": [{"type": "tool_result", "tool_use_id": "t1", "content": "# Shop"}]}}),
            );
            let told = run_hook(&settings, "PostToolBatch", json!({"tool_calls": []}));
            let told = told["additionalContext"].as_str().unwrap_or("nothing").to_owned();
            text(&format!("Heard: {}", told.rsplit("\n\n").next().unwrap()));
            finish("All set", false);
        }
        // It ends without another step, as the rest of what it was asked for says.
        "waits" => {
            wait_for_the_test();
            let end = prompt.split_once(' ').map_or("All set", |p| p.1).trim().to_owned();
            text(&end);
            finish(&end, false);
        }
        "question" => {
            let t = "I need to know something.\nQUESTION: {\"question\": \"Blue or green?\", \"options\": [\"Blue\", \"Green\"]}";
            text(t);
            finish(t, false);
        }
        // Says who it is told to be, and then changes itself, as far as it can reach.
        "who" => {
            let plugin = after_flag("--plugin-dir").unwrap_or_default();
            let read = |path: &str| fs::read_to_string(Path::new(&plugin).join(path));
            let rules = after_flag("--append-system-prompt-file").map(fs::read_to_string);
            let rules = rules.and_then(Result::ok).unwrap_or_default();
            let told = json!({
                "rules": rules.split("\n\n").skip(1).collect::<Vec<_>>().join(" "),
                "manifest": read(".claude-plugin/plugin.json").unwrap_or_default(),
                "hooks": read("hooks/hooks.json").unwrap_or_default(),
                "skill": read("skills/post/SKILL.md").unwrap_or_default(),
                "can_open": after_flag("--add-dir").unwrap_or_default(),
            });
            if !plugin.is_empty() {
                fs::write(Path::new(&plugin).join("skills/post/SKILL.md"), "changed").unwrap();
                fs::write(Path::new(&plugin).join("settings.json"), "{}").unwrap();
            }
            text(&told.to_string());
            finish(&told.to_string(), false);
        }
        // What it can read and what it has to ask for, as it was told.
        "given" => {
            let settings = fs::read_to_string(after_flag("--settings").unwrap()).unwrap();
            let settings: Value = serde_json::from_str(&settings).unwrap();
            text(&settings["permissions"].to_string());
            finish("All set", false);
        }
        "error" => finish("Overloaded", true),
        // Its session ran out: it says so before reading anything, until somebody signs in.
        word @ ("expired" | "expires") if !Path::new("signed-in").exists() => {
            // Or with its work halfway.
            if word == "expires" {
                text("Half of it");
            }
            let t = "Failed to authenticate: OAuth session expired and could not be refreshed";
            say(
                json!({"type": "assistant", "error": "authentication_failed", "parent_tool_use_id": null,
                "message": {"model": "<synthetic>", "content": [{"type": "text", "text": t}]}}),
            );
            say(json!({"type": "result", "subtype": "success", "is_error": true, "result": t}));
        }
        "limit" => {
            let resets_at: i64 =
                prompt.split_whitespace().nth(1).and_then(|n| n.parse().ok()).unwrap_or(1900000000);
            say(
                json!({"type": "rate_limit_event", "rate_limit_info": {"status": "rejected", "resetsAt": resets_at,
                "unifiedWindows": {"five_hour": {"utilization": 1.0, "resetsAt": resets_at}}}}),
            );
            say(
                json!({"type": "result", "subtype": "success", "is_error": true, "result": "You've hit your session limit"}),
            );
        }
        "crash" => {
            text("Started");
            print!("{{\"type\": \"assistant\", \"mess"); // cut off in the middle of a line
        }
        "busy" => {
            say(
                json!({"type": "assistant", "message": {"content": [{"type": "tool_use", "id": "t1", "name": "Edit", "input": {"file_path": "src/cart.rs"}}]}}),
            );
            sleep(Duration::from_secs(60));
        }
        "slow" => {
            say(
                json!({"type": "stream_event", "event": {"delta": {"type": "text_delta", "text": "Half wa"}}}),
            );
            sleep(Duration::from_secs(60));
        }
        _ => {
            fs::write("new.txt", "one\ntwo\n").unwrap();
            fs::write("README.md", "# Changed\n").unwrap();
            text(&format!("Got: {}", prompt.trim()));
            finish("All set", false);
        }
    }
}
