//! Whose Codex it is, its models and what is left of the plan: it says so without spending any.

use super::server::Server;
use crate::{
    ai::{Account, Limit, Model},
    common::Res,
};
use serde_json::{Value, json};
use std::{path::Path, process::Stdio};

/// Opens a Codex that is asked for nothing: no conversation and no turn.
pub fn account(codex: &Path, folder: &Path) -> Res<(Account, Vec<Limit>)> {
    let mut server = Server::open(codex, folder, Stdio::null())?;
    let who = server.ask("account/read", json!({"refreshToken": false}));
    // Without a session there are neither limits nor models, and that is no failure.
    let limits = server.ask("account/rateLimits/read", json!({})).unwrap_or_default();
    let models = server.ask("model/list", json!({"includeHidden": false})).unwrap_or_default();
    drop(server);
    let account = Account { models: read_models(&models), ..read_account(&who?) };
    Ok((account, read_all_limits(&limits)))
}

fn text(v: &Value, key: &str) -> String {
    v[key].as_str().unwrap_or_default().to_owned()
}

fn read_account(answer: &Value) -> Account {
    let a = &answer["account"];
    Account {
        // Another provider needs no account of OpenAI.
        signed_in: a.is_object() || answer["requiresOpenaiAuth"] == false,
        email: text(a, "email"),
        plan: text(a, "planType"),
        models: Vec::new(),
    }
}

/// The one Codex would choose goes first.
fn read_models(answer: &Value) -> Vec<Model> {
    let mut all: Vec<&Value> = answer["data"].as_array().into_iter().flatten().collect();
    all.sort_by_key(|v| v["isDefault"] != true);
    let read = |v: &&Value| {
        let efforts = v["supportedReasoningEfforts"].as_array().into_iter().flatten();
        Model {
            id: text(v, "model"),
            name: text(v, "displayName"),
            note: text(v, "description"),
            efforts: efforts.map(|e| text(e, "reasoningEffort")).collect(),
            default_effort: text(v, "defaultReasoningEffort"),
        }
    };
    all.iter().map(read).collect()
}

/// Those of the account and, if there are, those of a single model.
fn read_all_limits(answer: &Value) -> Vec<Limit> {
    match answer["rateLimitsByLimitId"].as_object() {
        Some(all) if !all.is_empty() => all.values().flat_map(read_limits).collect(),
        _ => read_limits(&answer["rateLimits"]),
    }
}

/// How many there are, and how long each one lasts, depends on the plan.
pub(super) fn read_limits(all: &Value) -> Vec<Limit> {
    let scope = if all["limitId"] == "codex" { String::new() } else { text(all, "limitName") };
    let window = |v: &Value| {
        let minutes = v["windowDurationMins"].as_u64().unwrap_or(0);
        let kind = match minutes {
            300 => "session",
            10_080 => "weekly_all",
            _ => "window",
        };
        let days = if kind == "window" { (minutes / 1440) as u32 } else { 0 };
        let resets_at = v["resetsAt"].as_i64().unwrap_or(0) * 1000;
        let limit = Limit::new(kind, v["usedPercent"].as_f64()?, resets_at);
        Some(Limit { scope: scope.clone(), days, ..limit })
    };
    [&all["primary"], &all["secondary"]].into_iter().filter_map(window).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_account_with_its_models_and_the_one_of_codex_first() {
        let a = read_account(&json!({"requiresOpenaiAuth": true,
            "account": {"type": "chatgpt", "email": "a@b.c", "planType": "free"}}));
        assert_eq!((a.signed_in, a.email.as_str(), a.plan.as_str()), (true, "a@b.c", "free"));
        let models = read_models(&json!({"data": [
            {"model": "gpt-a", "displayName": "GPT-A", "description": "Fast", "isDefault": false},
            {"model": "gpt-b", "displayName": "GPT-B", "isDefault": true,
                "defaultReasoningEffort": "high",
                "supportedReasoningEfforts": [{"reasoningEffort": "low"}, {"reasoningEffort": "high"}]},
        ]}));
        assert_eq!(models.iter().map(|m| m.name.as_str()).collect::<Vec<_>>(), ["GPT-B", "GPT-A"]);
        assert_eq!(models[0].efforts, ["low", "high"]);
        assert_eq!(models[0].default_effort, "high");
    }

    #[test]
    fn without_a_session_it_says_so_and_with_a_key_there_is_no_plan() {
        assert!(!read_account(&json!({"account": null, "requiresOpenaiAuth": true})).signed_in);
        assert!(read_account(&json!({"account": null, "requiresOpenaiAuth": false})).signed_in);
        let key = read_account(&json!({"account": {"type": "apiKey"}, "requiresOpenaiAuth": true}));
        assert!(key.signed_in && key.plan.is_empty());
    }

    #[test]
    fn the_windows_of_each_plan() {
        let window = |used: u32, minutes: u32| json!({"usedPercent": used, "windowDurationMins": minutes, "resetsAt": 1800660905});
        let free = json!({"rateLimits": {"limitId": "codex", "primary": window(82, 43200), "secondary": null}});
        let month = Limit { days: 30, ..Limit::new("window", 82.0, 1_800_660_905_000) };
        assert_eq!(read_all_limits(&free), [month]);
        let paid = json!({"rateLimits": {}, "rateLimitsByLimitId": {
            "codex": {"limitId": "codex", "primary": window(5, 300), "secondary": window(9, 10080)},
            "spark": {"limitId": "spark", "limitName": "Spark", "primary": window(1, 300)}}});
        let read: Vec<_> = read_all_limits(&paid).into_iter().map(|l| (l.kind, l.scope)).collect();
        let named = |k: &str, s: &str| (k.to_owned(), s.to_owned());
        assert_eq!(
            read,
            [named("session", ""), named("weekly_all", ""), named("session", "Spark")]
        );
        assert!(read_all_limits(&Value::Null).is_empty());
    }
}
