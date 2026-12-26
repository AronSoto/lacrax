//! Stands in for GitHub CLI: `gh.json`, where it is opened, says how GitHub is and keeps its PRs.

use serde_json::{Value, json};
use std::{fs, io::Read, process::exit, thread::sleep, time::Duration};

const STATE: &str = "gh.json";

/// Leaves with what GitHub answers to a request that it refuses.
fn refuse(code: i32, answer: Value, said: &str) -> ! {
    if !answer.is_null() {
        print!("{answer}");
    }
    eprintln!("{said}");
    exit(code)
}

pub(crate) fn run(args: &[String]) {
    let mut github: Value = fs::read_to_string(STATE)
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or(json!({}));
    if args[1] == "auth" {
        // The real one stops here to ask whether it can change the git of the person.
        if std::env::var_os("GH_PROMPT_DISABLED").is_none() {
            return;
        }
        github["login"] = "ana".into();
        fs::write(STATE, github.to_string()).unwrap();
        return;
    }
    if github["offline"] == true {
        refuse(1, Value::Null, "dial tcp: lookup api.github.com: no such host");
    }
    if !github["login"].is_string() {
        refuse(4, Value::Null, "To get started with GitHub CLI, please run:  gh auth login");
    }
    let mut asked = String::new();
    if args.iter().any(|a| a == "--input") {
        std::io::stdin().read_to_string(&mut asked).unwrap();
    }
    let asked: Value = serde_json::from_str(&asked).unwrap_or_default();
    let list = |v: &Value| v.as_array().cloned().unwrap_or_default();
    match args[2].as_str() {
        "user" => print!("{}", json!({"login": github["login"]})),
        "graphql" => {
            sleep(Duration::from_millis(github["slow_look"].as_u64().unwrap_or(0)));
            let with = &asked["variables"];
            let base = with["base"].as_str().unwrap().trim_start_matches("refs/heads/");
            let known = list(&github["branches"]).iter().any(|b| b == base);
            let open: Vec<_> = list(&github["pulls"])
                .into_iter()
                .filter(|p| p["head"] == with["head"] && p["state"] == "open")
                .collect();
            let repo =
                format!("{}/{}", with["owner"].as_str().unwrap(), with["name"].as_str().unwrap());
            let there = json!({"nameWithOwner": repo, "viewerPermission": github["permission"],
                "visibility": github["visibility"], "defaultBranchRef": {"name": "main"},
                "ref": known.then(|| json!({"name": base})), "pullRequests": {"nodes": open}});
            print!(
                "{}",
                json!({"data": {"viewer": {"login": github["login"]}, "repository": there}})
            );
        }
        path if !path.ends_with("/pulls") => {
            let number: usize = path.rsplit('/').next().unwrap().parse().unwrap();
            print!("{}", github["pulls"][number - 1]);
        }
        path => {
            if let Some(why) = github["refuses"].as_str() {
                let answer = json!({"message": "Validation Failed", "status": "422", "errors": [{"message": why}]});
                refuse(1, answer, "gh: Validation Failed (HTTP 422)");
            }
            sleep(Duration::from_millis(github["slow"].as_u64().unwrap_or(0)));
            let mut all = list(&github["pulls"]);
            let repo = path.trim_start_matches("repos/").trim_end_matches("/pulls");
            let url = format!("https://github.com/{repo}/pull/{}", all.len() + 1);
            let mut made = asked;
            made["url"] = url.clone().into();
            made["isCrossRepository"] = false.into();
            made["state"] = "open".into();
            made["merged"] = false.into();
            all.push(made);
            github["pulls"] = all.into();
            fs::write(STATE, github.to_string()).unwrap();
            print!("{}", json!({"html_url": url}));
        }
    }
}
