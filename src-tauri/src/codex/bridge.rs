//! `lacrax codex <run>`: stays with a turn of Codex, which leaves without acting if it dies.

use super::{
    permissions::CHANGE,
    reads,
    server::{Input, Server},
    servers,
};
use crate::{
    ai::{
        Launch,
        permissions::{Answer, ask, denial, write_whole},
        said,
    },
    common::{Problem, Reason, Res, lock},
};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::{
    collections::{HashMap, HashSet},
    fs, io,
    path::{Path, PathBuf},
    process::Stdio,
    sync::{Arc, Mutex},
    thread,
    time::Duration,
};

/// Without the first part it gave up one time in three, since its sandbox is read-only.
const ASKING: &str = " Permissions work on their own here. Run the command or make the edit directly: the person gets the \
request by itself, and once they allow it, it runs and it writes, although your sandbox says that it is read-only. So never ask \
for a permission in words or with QUESTION, and never say that you cannot change something before you tried. To edit a file use \
apply_patch and not a command: it shows the person each line that changes. When they deny something, do not try it in another \
way; but if they tell you what to do instead, do it, asking again like for anything else. Only the simplest commands that read \
your worktree do not wait. To read, use one of these on its own, with plain paths and no variables, scripts or redirections: \
Get-Content, Get-ChildItem, Select-String, rg, git status, git diff, git log and git show.";

const ONLY_PLAN: &str = " This time only plan: change nothing, and end with the steps you propose for the person to approve.";

/// What the window reads of a turn. The rest is noise, and there is a lot of it.
const SHOWN: [&str; 7] = [
    "turn/started",
    "turn/completed",
    "item/started",
    "item/completed",
    "item/agentMessage/delta",
    "thread/tokenUsage/updated",
    "account/rateLimits/updated",
];

/// What a turn needs, left on disk for the program that stays with it.
#[derive(Serialize, Deserialize)]
pub(super) struct Job {
    codex: PathBuf,
    folder: PathBuf,
    /// Empty when the conversation starts here.
    session: String,
    model: String,
    effort: String,
    permissions: String,
    seconds: u64,
    rules: String,
    /// The files of its agent. It takes its skills and its servers: its hooks do not run here.
    plugin: Option<PathBuf>,
    /// What the person gave with their messages.
    reads: Vec<PathBuf>,
    only_answers: bool,
}

impl Job {
    pub(super) fn of(codex: &Path, l: &Launch) -> Self {
        Self {
            codex: codex.into(),
            folder: l.folder.into(),
            session: if l.is_new { String::new() } else { l.session.into() },
            model: l.model.into(),
            effort: l.effort.into(),
            permissions: l.permissions.into(),
            seconds: l.seconds,
            rules: l.rules.into(),
            plugin: l.plugin.map(Path::to_owned),
            reads: l.reads.into(),
            only_answers: l.only_answers,
        }
    }

    fn skills(&self) -> Option<PathBuf> {
        self.plugin.as_ref().map(|plugin| plugin.join("skills")).filter(|skills| skills.exists())
    }

    pub(super) fn leave(&self, run: &Path) -> io::Result<()> {
        write_whole(&run.join("job.json"), json!(self).to_string().as_bytes())
            .map_err(|e| io::Error::other(e.detail))
    }
}

/// Each line whole, also with several permissions at once.
fn write(event: &Value) {
    println!("{event}");
}

/// Entry point. Codex speaks until its turn ends, and this program with it.
pub fn run(run: Option<&String>) {
    let Some(run) = run.map(PathBuf::from) else { return };
    if let Err(Problem { reason, detail }) = serve(&run) {
        write(&json!({"method": "lacrax/failed", "params": {"reason": reason, "message": detail}}));
        std::process::exit(1);
    }
}

fn serve(run: &Path) -> Res<()> {
    let broken = |e: &dyn std::fmt::Display| Reason::TaskNotPrepared.with(e);
    let job = fs::read(run.join("job.json")).map_err(|e| broken(&e))?;
    let job: Job = serde_json::from_slice(&job).map_err(|e| broken(&e))?;
    let text = io::read_to_string(io::stdin()).map_err(|e| broken(&e))?;
    let mut server = Server::open(&job.codex, &job.folder, Stdio::inherit())?;
    let mut servers = servers::of_the_person(&mut server, &job.folder)?;
    if let Some(plugin) = &job.plugin {
        servers::add_own(&mut servers, plugin)?;
    }
    let skills = job.skills();
    if let Some(skills) = &skills {
        // Only for this program, that lasts a turn: the Codex of the person keeps nothing.
        server.ask("skills/extraRoots/set", json!({"extraRoots": [skills]}))?;
    }
    let thread = open_thread(&mut server, &job, &servers)?;
    let id = start_turn(&mut server, &job, &thread, input(run, &text))?;
    let midway = Midway::default();
    if !job.only_answers {
        midway.listen(run, &server.input, &thread, &id);
    }
    // Now, before anything of this turn could have touched them.
    let given = skills.iter().chain(&job.reads).filter_map(|p| p.canonicalize().ok()).collect();
    let mut turn = Turn {
        run: run.into(),
        job: Arc::new(job),
        given,
        input: server.input.clone(),
        changes: HashMap::new(),
        gone: Arc::default(),
        allowed: Arc::default(),
    };
    while let Some(m) = server.next() {
        let (method, p) = (m["method"].as_str().unwrap_or_default(), &m["params"]);
        if !m["id"].is_null() {
            if method.is_empty() {
                midway.on_answer(run, &m);
            } else {
                turn.on_request(&m);
            }
            continue;
        }
        turn.listen(method, p);
        // One that nobody told to ask first could act on its own.
        if method == "mcpServer/startupStatus/updated" && !is_known(&servers, &p["name"]) {
            midway.end(run);
            return Err(Reason::CodexUnguarded.with(p["name"].as_str().unwrap_or_default()));
        }
        if SHOWN.contains(&method) {
            write(&m);
        }
        if method == "turn/completed" && p["threadId"] == thread {
            midway.end(run);
            return Ok(());
        }
    }
    // It left before the end: who watches sees that nothing says how it went.
    midway.end(run);
    Ok(())
}

fn is_known(servers: &Map<String, Value>, name: &Value) -> bool {
    name.as_str().is_some_and(|n| servers.contains_key(n))
}

fn open_thread(server: &mut Server, job: &Job, servers: &Map<String, Value>) -> Res<Value> {
    let asking = if job.only_answers { "" } else { ASKING };
    let plan = if job.permissions == "plan" { ONLY_PLAN } else { "" };
    // What is of its agent goes last: it is told that the rest goes before what it says.
    let (general, own) = match job.rules.split_once("\n\n") {
        Some((general, own)) => (general, format!("\n\n{own}")),
        None => (job.rules.as_str(), String::new()),
    };
    let mut how = json!({
        "cwd": job.folder,
        "approvalPolicy": "untrusted",
        "approvalsReviewer": "user",
        // Another one trusts the person's repository for good, and leaves edits without an end.
        "sandbox": "read-only",
        "developerInstructions": format!("{general}{asking}{plan}{own}"),
        // What the plugins and the apps bring does not always ask, and has no way to be told to.
        "config": {"features": {"plugins": false, "apps": false}, "mcp_servers": servers},
    });
    if !job.model.is_empty() {
        how["model"] = json!(job.model);
    }
    let opened = if job.session.is_empty() {
        server.ask("thread/start", how)?
    } else {
        how["threadId"] = json!(job.session);
        how["excludeTurns"] = json!(true);
        server.ask("thread/resume", how)?
    };
    // The rules of a company can change what was asked for.
    if opened["approvalPolicy"] != "untrusted" || opened["approvalsReviewer"] != "user" {
        return Err(Reason::CodexUnguarded.with(&opened["approvalPolicy"]));
    }
    let id = opened["thread"]["id"].clone();
    write(&json!({"method": "lacrax/opened", "params": {
        "threadId": id, "model": opened["model"], "agent": job.plugin}}));
    Ok(id)
}

fn input(run: &Path, text: &str) -> Vec<Value> {
    let mut images: Vec<_> = fs::read_dir(run.join("attachments"))
        .into_iter()
        .flat_map(|all| all.flatten().map(|e| e.path()))
        .collect();
    // 1.png, 2.png and 10.png, as the person put them.
    images.sort_by_key(|p| p.file_stem().and_then(|n| n.to_str()?.parse::<u32>().ok()));
    let text = json!({"type": "text", "text": text, "text_elements": []});
    let images = images.into_iter().map(|path| json!({"type": "localImage", "path": path}));
    std::iter::once(text).chain(images).collect()
}

/// The name that Codex gives to it.
fn start_turn(server: &mut Server, job: &Job, thread: &Value, input: Vec<Value>) -> Res<Value> {
    let mut turn = json!({
        "threadId": thread,
        "input": input,
        "approvalPolicy": "untrusted",
        "approvalsReviewer": "user",
    });
    if !job.model.is_empty() {
        turn["model"] = json!(job.model);
    }
    let effort = if job.effort.is_empty() { normal_effort(server, job) } else { json!(job.effort) };
    if effort.is_string() {
        turn["effort"] = effort;
    }
    server.ask("turn/start", turn).map(|started| started["turn"]["id"].clone())
}

/// A conversation keeps its last effort: the normal one has to be said by its name.
fn normal_effort(server: &mut Server, job: &Job) -> Value {
    if job.session.is_empty() || job.model.is_empty() {
        return Value::Null;
    }
    let all = server.ask("model/list", json!({"includeHidden": true})).unwrap_or_default();
    let known = all["data"].as_array().into_iter().flatten().find(|m| m["model"] == *job.model);
    known.map_or(Value::Null, |m| m["defaultReasoningEffort"].clone())
}

/// One more message of the person, in the middle of a turn.
fn steer(id: &str, thread: &Value, turn: &Value, text: &str) -> Value {
    json!({"id": id, "method": "turn/steer", "params": {
        "threadId": thread, "expectedTurnId": turn,
        "input": [{"type": "text", "text": text, "text_elements": []}]}})
}

/// What the person writes meanwhile, on its way to Codex.
#[derive(Clone, Default)]
struct Midway(Arc<Mutex<Told>>);

#[derive(Default)]
struct Told {
    is_over: bool,
    /// Those that Codex has not said yet whether it takes.
    asked: HashSet<String>,
}

impl Midway {
    fn listen(&self, run: &Path, input: &Input, thread: &Value, turn: &Value) {
        let (told, run, input) = (self.0.clone(), run.to_owned(), input.clone());
        let (thread, turn) = (thread.clone(), turn.clone());
        thread::spawn(move || {
            loop {
                {
                    let mut told = lock(&told);
                    if told.is_over {
                        return;
                    }
                    for (id, text) in said::take(&run) {
                        input.say(&steer(&id, &thread, &turn, &text));
                        told.asked.insert(id);
                    }
                }
                thread::sleep(Duration::from_millis(300));
            }
        });
    }

    fn on_answer(&self, run: &Path, m: &Value) {
        let id = m["id"].as_str().unwrap_or_default();
        if lock(&self.0).asked.remove(id) && m["error"].is_object() {
            said::give_back(run, id);
        }
    }

    /// Without an answer, nobody read them.
    fn end(&self, run: &Path) {
        let mut told = lock(&self.0);
        told.is_over = true;
        told.asked.drain().for_each(|id| said::give_back(run, &id));
    }
}

struct Turn {
    run: PathBuf,
    job: Arc<Job>,
    given: Vec<PathBuf>,
    input: Input,
    /// What each edit does: Codex says it before it asks, and not when it does.
    changes: HashMap<String, Value>,
    /// The requests that Codex took back.
    gone: Arc<Mutex<HashSet<String>>>,
    /// What the person allowed, by its action.
    allowed: Arc<Mutex<HashSet<String>>>,
}

/// What is asked for, whole, without what only tells one try from the next one.
fn action(asked: &Value) -> String {
    let mut asked = asked.clone();
    if let Some(p) = asked["params"].as_object_mut() {
        p.retain(|key, _| !["approvalId", "startedAtMs", "reason"].contains(&key.as_str()));
    }
    asked.to_string()
}

impl Turn {
    fn listen(&mut self, method: &str, p: &Value) {
        let (id, changes) = match method {
            "item/started" if p["item"]["type"] == "fileChange" => {
                (&p["item"]["id"], &p["item"]["changes"])
            }
            "item/fileChange/patchUpdated" => (&p["itemId"], &p["changes"]),
            "serverRequest/resolved" => {
                lock(&self.gone).insert(p["requestId"].to_string());
                return;
            }
            _ => return,
        };
        self.changes.insert(id.as_str().unwrap_or_default().into(), changes.clone());
    }

    /// Nothing is allowed here but the simplest: what is not understood is denied.
    fn on_request(&self, m: &Value) {
        let (id, p) = (m["id"].clone(), &m["params"]);
        let mut asked = json!({"method": m["method"], "params": p});
        let reply = |result: Value| self.input.say(&json!({"id": id, "result": result}));
        match m["method"].as_str().unwrap_or_default() {
            "item/commandExecution/requestApproval" | CHANGE if self.job.only_answers => {
                return reply(json!({"decision": "decline"}));
            }
            "item/commandExecution/requestApproval" => {
                if self.only_reads(p) {
                    return reply(json!({"decision": "accept"}));
                }
            }
            CHANGE => {
                let known = p["itemId"].as_str().and_then(|i| self.changes.get(i));
                let Some(changes) = known.filter(|c| c.as_array().is_some_and(|c| !c.is_empty()))
                else {
                    // Nobody can approve what cannot be shown.
                    return reply(json!({"decision": "decline"}));
                };
                match self.job.permissions.as_str() {
                    "plan" => return reply(json!({"decision": "decline"})),
                    "acceptEdits" if self.is_own_work(changes) => {
                        return reply(json!({"decision": "accept"}));
                    }
                    _ => asked["changes"] = changes.clone(),
                }
            }
            "mcpServer/elicitation/request" => {
                // A form or a page that a server wants filled in: nobody is in front of it.
                let is_tool = p["_meta"]["codex_approval_kind"] == "mcp_tool_call";
                if !is_tool || self.job.only_answers {
                    return reply(json!({"action": "decline", "content": null, "_meta": null}));
                }
            }
            "item/permissions/requestApproval" => {
                return reply(json!({"permissions": {}, "scope": "turn"}));
            }
            "item/tool/requestUserInput" => return reply(json!({"answers": {}})),
            _ => {
                let error = json!({"code": -32601, "message": "Lacrax does not do this"});
                return self.input.say(&json!({"id": id, "error": error}));
            }
        }
        // Where its sandbox is set up, Codex tries there first, and asks again to do it for real.
        if !p["itemId"].is_null() && lock(&self.allowed).remove(&action(&asked)) {
            return reply(json!({"decision": "accept"}));
        }
        self.wait_for_the_person(id, asked);
    }

    fn only_reads(&self, p: &Value) -> bool {
        let is_simple = p["kind"].is_null() || p["kind"] == "command";
        let line =
            p["command"].as_str().filter(|_| is_simple && p["networkApprovalContext"].is_null());
        let from = p["cwd"].as_str().map_or(self.job.folder.as_path(), Path::new);
        // There, nobody saw what it left in the copy, and git can run it: a hook, or a filter.
        let with_git = self.job.permissions != "acceptEdits";
        let reach = reads::Reach { copy: &self.job.folder, given: &self.given, from };
        line.is_some_and(|line| reads::only_reads(line, &reach, with_git))
    }

    /// Files of the copy, but not the hidden ones: `.git` or `.husky` hold what runs by itself.
    fn is_own_work(&self, changes: &Value) -> bool {
        let folder = &self.job.folder;
        let is_own = |path: &str| {
            let is_hidden = crate::ai::relative_path(&folder.to_string_lossy(), path)
                .split('/')
                .any(|part| part.starts_with('.'));
            !is_hidden && reads::is_inside(folder, folder, path)
        };
        changes.as_array().into_iter().flatten().all(|c| {
            let moved = &c["kind"]["move_path"];
            c["path"].as_str().is_some_and(is_own)
                && (moved.is_null() || moved.as_str().is_some_and(is_own))
        })
    }

    /// Apart: meanwhile Codex can say or ask for something else.
    fn wait_for_the_person(&self, id: Value, asked: Value) {
        let (run, input) = (self.run.clone(), self.input.clone());
        let (gone, allowed) = (self.gone.clone(), self.allowed.clone());
        let deadline = Duration::from_secs(self.job.seconds);
        thread::spawn(move || {
            let is_gone = || lock(&gone).contains(&id.to_string());
            let answer = ask(&run, deadline, asked.to_string().as_bytes(), is_gone);
            if is_gone() {
                return;
            }
            let is_allowed = matches!(answer, Ok(Answer::Allowed));
            if is_allowed {
                lock(&allowed).insert(action(&asked));
            }
            if let Ok(Answer::Denied(why)) = answer {
                let p = &asked["params"];
                write(&json!({"method": "lacrax/denied", "params": {
                    "threadId": p["threadId"], "itemId": p["itemId"], "message": why}}));
                // Before the answer: until it comes, the turn is there to hear it.
                if let Some(text) = said(&why) {
                    let steer = steer(&format!("said {id}"), &p["threadId"], &p["turnId"], &text);
                    input.say(&steer);
                }
            }
            let result = if asked["method"] == "mcpServer/elicitation/request" {
                let action = if is_allowed { "accept" } else { "decline" };
                json!({"action": action, "content": is_allowed.then(|| json!({})), "_meta": null})
            } else {
                json!({"decision": if is_allowed { "accept" } else { "decline" }})
            };
            input.say(&json!({"id": id, "result": result}));
        });
    }
}

/// Codex only takes a yes or a no: the reason of a no goes as one more message of the person.
fn said(why: &str) -> Option<String> {
    match denial(why) {
        Some((_, "")) if why.starts_with(crate::ai::permissions::EXPIRED) => Some(why.to_owned()),
        Some((_, "")) => None,
        Some((_, instead)) => {
            Some(format!("I did not allow that action. Do this instead: {instead}"))
        }
        None => None,
    }
}
