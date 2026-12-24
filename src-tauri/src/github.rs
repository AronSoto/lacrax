//! GitHub, through its official program: it has the session of the person, that Lacrax never sees.

use crate::common::{Problem, Reason, Res, no_window, own_window};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    io::Write,
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

const HOST: &str = "github.com";

/// Everything a pull request needs to know, in one trip.
const LOOK: &str = "query($owner: String!, $name: String!, $base: String!, $head: String!) {
  viewer { login }
  repository(owner: $owner, name: $name) {
    nameWithOwner visibility viewerPermission
    defaultBranchRef { name }
    ref(qualifiedName: $base) { name }
    pullRequests(headRefName: $head, states: OPEN, first: 20) { nodes { url isCrossRepository } }
  }
}";

#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum Connection {
    Ready,
    SignedOut,
    /// GitHub CLI is not on this machine.
    Missing,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Github {
    pub state: Connection,
    /// Whose account it is.
    pub login: String,
}

/// Where a pull request goes: the person reads it, and only that is what gets published.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct PullTarget {
    /// The account that signs it.
    pub login: String,
    /// "owner/name", as it is called today.
    pub repo: String,
    /// Anybody can read what goes there.
    pub is_public: bool,
    /// The branch it asks to enter.
    pub base: String,
    /// The one that is already open for this branch. Empty: there is none.
    pub url: String,
}

/// How a pull request is on GitHub right now.
#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum PullState {
    Open,
    /// Closed, and what it brought did not enter.
    Closed,
    Merged,
}

/// The one chosen or, without it, the first found on this machine.
pub fn locate(chosen: &str) -> Res<PathBuf> {
    let path = std::env::var_os("PATH").unwrap_or_default();
    // Its own folder too: installed while Lacrax is open, the PATH does not have it yet.
    let own = std::env::var_os("ProgramFiles").map(|p| Path::new(&p).join("GitHub CLI"));
    let mut all = std::env::split_paths(&path).chain(own).map(|d| d.join("gh.exe"));
    let found = if chosen.is_empty() { all.find(|p| p.is_file()) } else { Some(chosen.into()) };
    found.filter(|p: &PathBuf| p.is_file()).ok_or(Reason::GithubMissing.into())
}

/// Without going out to the network.
pub fn version(gh: &Path) -> Res<String> {
    let said = no_window(&mut Command::new(gh)).arg("--version").stdin(Stdio::null()).output();
    let said = said.map_err(|e| Reason::GithubMissing.with(e))?.stdout;
    let version = String::from_utf8_lossy(&said).split_whitespace().nth(2).map(str::to_owned);
    version.ok_or(Reason::GithubSilent.into())
}

/// Asks GitHub for something. Opened in a folder of Lacrax: in a project it would read its git.
fn ask(gh: &Path, folder: &Path, what: &str, with: Option<&Value>) -> Res<Value> {
    let mut c = Command::new(gh);
    no_window(&mut c).args(["api", what, "--hostname", HOST]).current_dir(folder);
    c.env("GH_PROMPT_DISABLED", "1").env("GH_NO_UPDATE_NOTIFIER", "1");
    if with.is_some() {
        c.args(["--input", "-"]);
    }
    let failed = |e: std::io::Error| Reason::GithubMissing.with(e);
    let mut child = c
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(failed)?;
    if let (Some(mut input), Some(with)) = (child.stdin.take(), with) {
        // If it has already closed, what it says next is the reason.
        let _ = input.write_all(with.to_string().as_bytes());
    }
    let done = child.wait_with_output().map_err(failed)?;
    let answer: Value = serde_json::from_slice(&done.stdout).unwrap_or_default();
    read(done.status.code(), answer, &String::from_utf8_lossy(&done.stderr))
}

fn read(code: Option<i32>, answer: Value, stderr: &str) -> Res<Value> {
    // 4: it has no session. 401: it had one, that GitHub no longer takes.
    if code == Some(4) || answer["status"] == "401" {
        return Err(Reason::GithubSignedOut.into());
    }
    if answer.is_null() {
        return Err(Reason::GithubSilent.with(stderr.trim()));
    }
    // A question that is answered in part ends as a failure too, with its data.
    if code == Some(0) || answer["data"].is_object() {
        return Ok(answer);
    }
    Err(Reason::GithubFailed.with(why(&answer).unwrap_or(stderr.trim())))
}

fn why(answer: &Value) -> Option<&str> {
    answer["errors"][0]["message"].as_str().or(answer["message"].as_str())
}

pub fn account(gh: &Path, folder: &Path) -> Res<Github> {
    let of = |state, login: &str| Github { state, login: login.to_owned() };
    match ask(gh, folder, "user", None) {
        Ok(user) => Ok(of(Connection::Ready, user["login"].as_str().unwrap_or_default())),
        Err(Problem { reason: Reason::GithubSignedOut, .. }) => Ok(of(Connection::SignedOut, "")),
        Err(e) => Err(e),
    }
}

/// Where a pull request of this branch would go, or why this account cannot make it.
pub fn look(gh: &Path, folder: &Path, repo: &str, branch: &str, from: &str) -> Res<PullTarget> {
    let (owner, name) = repo.split_once('/').unwrap_or_default();
    let base = format!("refs/heads/{from}");
    let with = json!({"query": LOOK, "variables":
        {"owner": owner, "name": name, "base": base, "head": branch}});
    read_target(&ask(gh, folder, "graphql", Some(&with))?, repo)
}

fn read_target(answer: &Value, asked: &str) -> Res<PullTarget> {
    let (there, text) = (&answer["data"]["repository"], |v: &Value| v.as_str().map(str::to_owned));
    let Some(repo) = text(&there["nameWithOwner"]) else {
        // An organization that asks for one more step says so itself.
        return Err(match why(answer) {
            Some(e) if answer["errors"][0]["type"] != "NOT_FOUND" => Reason::GithubFailed.with(e),
            _ => Reason::RepoHidden.with(asked),
        });
    };
    if !matches!(there["viewerPermission"].as_str(), Some("ADMIN" | "MAINTAIN" | "WRITE")) {
        return Err(Reason::RepoReadOnly.with(repo));
    }
    // A branch that only the person has cannot receive it: then, the main one.
    let base = text(&there["ref"]["name"]).or(text(&there["defaultBranchRef"]["name"]));
    let mut open = there["pullRequests"]["nodes"].as_array().into_iter().flatten();
    // Anybody can have a branch called the same in a copy of the repository.
    let own = open.find(|p| p["isCrossRepository"] == false);
    Ok(PullTarget {
        login: text(&answer["data"]["viewer"]["login"]).unwrap_or_default(),
        repo,
        // In doubt, it is said to be public.
        is_public: there["visibility"].as_str().is_none_or(|v| v == "PUBLIC"),
        base: base.unwrap_or_default(),
        url: own.and_then(|p| text(&p["url"])).unwrap_or_default(),
    })
}

/// Creates it, with its branch already there, and returns its address.
pub fn create_pull(
    gh: &Path,
    folder: &Path,
    to: &PullTarget,
    branch: &str,
    title: &str,
    text: &str,
) -> Res<String> {
    let with = json!({"title": title, "body": text, "head": branch, "base": to.base});
    let answer = ask(gh, folder, &format!("repos/{}/pulls", to.repo), Some(&with));
    let answer = answer.map_err(|e| Reason::PullFailed.with(e.detail))?;
    let url = answer["html_url"].as_str().map(str::to_owned);
    url.ok_or(Reason::PullFailed.into())
}

/// How the one at this address is now: the person may have closed or merged it over there.
pub fn pull_state(gh: &Path, folder: &Path, url: &str) -> Res<PullState> {
    // "https://github.com/ana/shop/pull/12" is asked for as "repos/ana/shop/pulls/12".
    let path = url.strip_prefix("https://github.com/").and_then(|p| p.split_once("/pull/"));
    let (repo, number) = path.ok_or(Reason::GithubFailed.with(url))?;
    let pull = ask(gh, folder, &format!("repos/{repo}/pulls/{number}"), None)?;
    Ok(match (pull["merged"].as_bool(), pull["state"].as_str()) {
        (Some(true), _) => PullState::Merged,
        (_, Some("closed")) => PullState::Closed,
        _ => PullState::Open,
    })
}

/// The sign-in is of GitHub, in its page: Lacrax neither sees it nor takes part.
pub fn sign_in(gh: &Path, folder: &Path) -> Res<()> {
    let mut c = Command::new(gh);
    own_window(&mut c).args(["auth", "login", "--hostname", HOST]).current_dir(folder);
    // Otherwise it first offers to change the git of the person, which nobody needs here.
    c.env("GH_PROMPT_DISABLED", "1");
    let opened = c.args(["--git-protocol", "https", "--web"]).spawn();
    opened.map(drop).map_err(|e| Reason::GithubMissing.with(e))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn repository(change: Value) -> Value {
        let mut there = json!({"nameWithOwner": "ana/shop", "visibility": "PRIVATE",
            "viewerPermission": "WRITE", "defaultBranchRef": {"name": "main"},
            "ref": {"name": "develop"}, "pullRequests": {"nodes": []}});
        for (key, value) in change.as_object().unwrap() {
            there[key] = value.clone();
        }
        json!({"data": {"viewer": {"login": "ana"}, "repository": there}})
    }
    fn target(change: Value) -> Res<PullTarget> {
        read_target(&repository(change), "ana/shop")
    }

    #[test]
    fn why_github_did_not_answer_is_told_apart() {
        let why = |code, answer: Value, stderr: &str| read(Some(code), answer, stderr).unwrap_err();
        // As version 2.102 of GitHub CLI says each one.
        assert_eq!(
            why(4, Value::Null, "please run: gh auth login").reason,
            Reason::GithubSignedOut
        );
        let expired = json!({"message": "Bad credentials", "status": "401"});
        assert_eq!(why(1, expired, "gh: Bad").reason, Reason::GithubSignedOut);
        let offline = why(1, Value::Null, "dial tcp: no such host\n");
        assert_eq!(offline, Reason::GithubSilent.with("dial tcp: no such host"));
        let refused = json!({"message": "Validation Failed", "status": "422",
            "errors": [{"message": "No commits between main and x"}]});
        let refused = why(1, refused, "gh: Validation Failed (HTTP 422)");
        assert_eq!(refused, Reason::GithubFailed.with("No commits between main and x"));
    }

    #[test]
    fn a_branch_that_github_does_not_have_leaves_it_for_the_main_one() {
        assert_eq!(target(json!({})).unwrap().base, "develop");
        assert_eq!(target(json!({"ref": null})).unwrap().base, "main");
    }

    #[test]
    fn who_cannot_upload_knows_it_before_anything_leaves() {
        for permission in [json!("READ"), json!("TRIAGE"), Value::Null] {
            let e = target(json!({"viewerPermission": permission})).unwrap_err();
            assert_eq!(e, Reason::RepoReadOnly.with("ana/shop"));
        }
        let hidden = json!({"data": {"repository": null}, "errors": [{"type": "NOT_FOUND", "message": "Could not"}]});
        assert_eq!(read_target(&hidden, "a/b").unwrap_err(), Reason::RepoHidden.with("a/b"));
        let closed = json!({"data": {"repository": null}, "errors": [{"type": "FORBIDDEN", "message": "SAML"}]});
        assert_eq!(read_target(&closed, "a/b").unwrap_err(), Reason::GithubFailed.with("SAML"));
    }

    #[test]
    fn only_what_is_surely_private_is_not_called_public() {
        assert!(!target(json!({})).unwrap().is_public);
        assert!(!target(json!({"visibility": "INTERNAL"})).unwrap().is_public);
        assert!(target(json!({"visibility": "PUBLIC"})).unwrap().is_public);
        assert!(target(json!({"visibility": null})).unwrap().is_public);
    }

    #[test]
    fn the_pull_request_of_a_stranger_with_the_same_branch_is_not_ours() {
        let node = |url: &str, other: bool| json!({"url": url, "isCrossRepository": other});
        let open = |nodes: Value| target(json!({"pullRequests": {"nodes": nodes}})).unwrap().url;
        assert_eq!(open(json!([node("theirs", true)])), "");
        assert_eq!(open(json!([node("theirs", true), node("ours", false)])), "ours");
    }
}
