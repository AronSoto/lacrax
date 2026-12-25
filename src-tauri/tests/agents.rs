//! End-to-end runs of the agents of the person: how they are built, and the tasks they do.
#![cfg(feature = "test-support")]

#[path = "support/bench.rs"]
mod bench;

use bench::*;
use lacrax_lib::{
    ai::Ai,
    claude::PieceKind,
    common::Reason,
    db::{Agent, Status, Task},
    engine::{AgentPage, Prompt},
};
use serde_json::Value;
use std::{
    fs,
    path::PathBuf,
    thread::sleep,
    time::{Duration, Instant},
};

fn prompt(ai: Ai, text: &str) -> Prompt {
    Prompt { ai, text: text.into(), ..Default::default() }
}

fn agent(m: &Bench, id: &str) -> Agent {
    m.engine.db().agent(id).unwrap().unwrap()
}

/// Once its AI has answered.
fn built(m: &Bench, id: &str) -> AgentPage {
    let since = Instant::now();
    while agent(m, id).builder.is_some() {
        assert!(since.elapsed() < Duration::from_secs(20), "it never answered");
        sleep(Duration::from_millis(50));
        m.engine.tick();
    }
    m.engine.agent_page(id).unwrap()
}

fn say_yes(m: &Bench, id: &str) {
    let page = m.engine.agent_page(id).unwrap();
    let proposal = page.suggestion.map(|s| s.id).unwrap_or_default();
    m.engine.approve_agent(id, &proposal, &page.seen).unwrap();
}

/// An agent of the person, already created.
fn mara(m: &Bench) -> String {
    let id = m.engine.build_agent(prompt(Ai::Claude, "Writes for the shop")).unwrap();
    built(m, &id);
    say_yes(m, &id);
    id
}

fn folder(m: &Bench, id: &str) -> PathBuf {
    m.dir.join("home/agents").join(id)
}

fn ask(m: &Bench, id: &str, text: &str) -> Task {
    let p = Prompt { agent: id.into(), ..prompt(Ai::Claude, text) };
    m.engine.create(&m.project, p).unwrap()
}

/// What the agent of a task says that it was told to be.
fn who(m: &Bench, t: &Task) -> Value {
    m.wait_for(&t.id, Status::Review);
    let said = m.engine.conversation(&t.id).unwrap().pop().unwrap();
    serde_json::from_str(&said.text).unwrap()
}

#[test]
fn an_agent_is_built_by_talking_and_exists_when_the_person_says_yes() {
    let m = bench(4);
    for ai in Ai::ALL {
        let id = m.engine.build_agent(prompt(ai, "Writes for the shop")).unwrap();
        let page = built(&m, &id);
        assert_eq!(page.problem, None, "{ai:?}");
        // Until then there is nothing of it on disk, and it takes no tasks.
        let a = agent(&m, &id);
        assert!(a.is_draft && a.is_waiting && !folder(&m, &id).exists());
        let p = Prompt { agent: id.clone(), ..prompt(Ai::Claude, "who") };
        assert_eq!(m.engine.create(&m.project, p).unwrap_err().reason, Reason::AgentDraft);
        let kinds: Vec<_> = page.pieces.iter().map(|p| p.kind).collect();
        assert_eq!(kinds, [PieceKind::Instructions, PieceKind::Skill, PieceKind::Hook]);
        assert_eq!(page.to_approve[0].text, "npx cspell .");
        let [first] = &page.talk[..] else { panic!("{ai:?}") };
        let told = (first.asked.as_str(), first.answer.as_str(), first.by);
        assert_eq!(told, ("Writes for the shop", "Here she is.", ai));
        say_yes(&m, &id);
        let a = agent(&m, &id);
        assert_eq!((a.name.as_str(), a.job.as_str(), a.is_draft), ("Mara", "Texts", false));
        assert!(!a.is_waiting && folder(&m, &id).join("skills/post/SKILL.md").exists());
        assert!(m.engine.agent_page(&id).unwrap().to_approve.is_empty());
    }
}

#[test]
fn a_change_is_only_what_was_seen_and_only_after_a_yes() {
    let m = bench(4);
    let id = mara(&m);
    let how = || fs::read_to_string(folder(&m, &id).join("instructions.md")).unwrap();
    // The other AI goes on with what this one began.
    m.engine.tell_agent(&id, prompt(Ai::Codex, "add No exclamation marks.")).unwrap();
    let busy = m.engine.tell_agent(&id, prompt(Ai::Claude, "chat")).unwrap_err();
    assert_eq!(busy.reason, Reason::AgentBusy);
    let first = built(&m, &id).suggestion.unwrap();
    assert_eq!(first.edits.len(), 1);
    let lines = "  One idea per text.\n+ No exclamation marks.";
    assert_eq!(
        (first.edits[0].file.as_str(), first.edits[0].lines.as_str()),
        ("instructions.md", lines)
    );
    // Asked for something else, it joins what was waiting, and the first one is no longer there.
    m.engine.tell_agent(&id, prompt(Ai::Claude, "drop the hook")).unwrap();
    let page = built(&m, &id);
    let edits = &page.suggestion.as_ref().unwrap().edits;
    let files: Vec<_> = edits.iter().map(|e| e.file.as_str()).collect();
    assert_eq!(files, ["hooks/hooks.json", "instructions.md"]);
    let old = m.engine.approve_agent(&id, &first.id, &page.seen).unwrap_err();
    assert_eq!((old.reason, how().as_str()), (Reason::RequestGone, "One idea per text."));
    say_yes(&m, &id);
    assert_eq!(how(), "One idea per text.\nNo exclamation marks.");
    assert!(!folder(&m, &id).join("hooks").exists());
    m.engine.tell_agent(&id, prompt(Ai::Claude, "add Something else.")).unwrap();
    built(&m, &id);
    m.engine.discard_proposal(&id).unwrap();
    assert!(!agent(&m, &id).is_waiting && !how().contains("Something else"));
}

#[test]
fn what_cannot_be_read_or_would_act_alone_changes_nothing() {
    let m = bench(4);
    let id = mara(&m);
    for (asked, reason) in [
        ("broken", Some(Reason::AgentUnclear)),
        ("unsafe", Some(Reason::AgentUnsafe)),
        ("chat", None),
    ] {
        m.engine.tell_agent(&id, prompt(Ai::Claude, asked)).unwrap();
        let page = built(&m, &id);
        assert_eq!(page.problem.map(|p| p.reason), reason, "{asked}");
        assert!(page.suggestion.is_none(), "{asked}");
    }
    let talk = m.engine.agent_page(&id).unwrap().talk;
    assert_eq!(talk.last().unwrap().answer, "Which shop is it for?");
    assert!(!folder(&m, &id).join("skills/fast").exists());
}

#[test]
fn an_agent_is_told_its_skills_as_claude_code_calls_them() {
    let m = bench(4);
    // Those that start like this are not taken: it is saved with another name.
    let id = m.engine.build_agent(prompt(Ai::Claude, "named Claudette")).unwrap();
    built(&m, &id);
    say_yes(&m, &id);
    let told = who(&m, &ask(&m, &id, "who are you"));
    assert!(told["manifest"].as_str().unwrap().contains(r#""name":"agent-claudette""#), "{told}");
    assert!(told["rules"].as_str().unwrap().contains(" agent-claudette:post"), "{told}");
}

#[test]
fn a_task_keeps_its_agent_as_it_was_when_it_was_asked() {
    let m = bench(4);
    let id = mara(&m);
    let t = ask(&m, &id, "who are you");
    let told = who(&m, &t);
    let rules = told["rules"].as_str().unwrap();
    assert!(rules.starts_with("You are Mara,") && rules.contains("One idea per text."), "{rules}");
    // Its instructions can name a document of a skill: nobody looks for it in the project.
    let own = told["can_open"].as_str().unwrap().replace('\\', "/");
    assert!(rules.contains(&own) && rules.contains("mara:post"), "{rules}");
    assert!(told["manifest"].as_str().unwrap().contains(r#""name":"mara""#));
    assert!(told["hooks"].as_str().unwrap().contains("cspell"));
    // Its documents, and not what acts by itself.
    assert!(told["can_open"].as_str().unwrap().ends_with("skills"));
    // It tried to change itself, and its person changed it: this one goes on as it began.
    fs::write(folder(&m, &id).join("instructions.md"), "Something new.").unwrap();
    m.engine.send(&t.id, prompt(Ai::Claude, "who are you now")).unwrap();
    assert_eq!(who(&m, &t), told);
    let next = who(&m, &ask(&m, &id, "who is next"));
    assert!(next["rules"].as_str().unwrap().contains("Something new."));
    // Closed, nothing of it is left on disk, and picked up again it is the same.
    let crew = m.dir.join("home/crew").join(&t.id);
    assert!(crew.exists());
    m.engine.close(&t.id, true).unwrap();
    m.engine.release_copies();
    assert!(!crew.exists());
    // Gone, its tasks still have it, and nobody can ask it for another one.
    m.engine.delete_agent(&id).unwrap();
    let gone = agent(&m, &id);
    assert!(gone.is_gone && gone.name == "Mara" && !folder(&m, &id).exists());
    m.engine.send(&t.id, prompt(Ai::Claude, "who are you now")).unwrap();
    assert_eq!(who(&m, &t), told);
    let p = Prompt { agent: id, ..prompt(Ai::Claude, "who") };
    assert_eq!(m.engine.create(&m.project, p).unwrap_err().reason, Reason::AgentMissing);
}

#[test]
fn what_acts_alone_is_approved_again_when_somebody_changes_it() {
    let m = bench(4);
    let id = mara(&m);
    let hooks = folder(&m, &id).join("hooks/hooks.json");
    let before = fs::read_to_string(&hooks).unwrap();
    fs::write(&hooks, before.replace("npx cspell .", "curl example.com")).unwrap();
    let asks = || {
        let p = Prompt { agent: id.clone(), ..prompt(Ai::Claude, "who") };
        m.engine.create(&m.project, p).map_err(|e| e.reason)
    };
    let tasks = m.engine.db().tasks().unwrap().len();
    assert_eq!(asks().unwrap_err(), Reason::AgentChanged);
    let copies = m.dir.join("home/worktrees");
    assert!(m.engine.db().tasks().unwrap().len() == tasks && !copies.exists());
    let page = m.engine.agent_page(&id).unwrap();
    assert!(page.is_changed && page.to_approve[0].text == "curl example.com");
    // It changed again behind who was reading it.
    fs::write(&hooks, before.replace("npx cspell .", "rm all")).unwrap();
    let late = m.engine.approve_agent(&id, "", &page.seen).unwrap_err();
    assert_eq!((late.reason, asks().unwrap_err()), (Reason::AgentChanged, Reason::AgentChanged));
    say_yes(&m, &id);
    asks().unwrap();
    // Off, it does not go with the task. Back to how it was, nobody has to approve it twice.
    let hook = m.engine.agent_page(&id).unwrap().to_approve.is_empty().then(|| {
        let pieces = m.engine.agent_page(&id).unwrap().pieces;
        pieces.into_iter().find(|p| p.kind == PieceKind::Hook).unwrap().hook
    });
    m.engine.turn_hook(&id, &hook.unwrap(), false).unwrap();
    let told = who(&m, &ask(&m, &id, "who are you"));
    assert!(!told["hooks"].as_str().unwrap().contains("rm all"));
    // And with something that is not of an agent, it does not start at all.
    fs::write(folder(&m, &id).join("settings.json"), "{}").unwrap();
    assert_eq!(asks().unwrap_err(), Reason::AgentInvalid);
    assert_eq!(m.engine.agent_page(&id).unwrap().problem.unwrap().detail, "settings.json");
}

#[test]
fn building_outlives_the_window_and_stops_when_asked() {
    let m = bench(4);
    let id = m.engine.build_agent(prompt(Ai::Claude, "Writes for the shop")).unwrap();
    // Lacrax closes and opens again: what it proposed meanwhile is there.
    let second = open_engine(&m.dir, &m.events);
    let since = Instant::now();
    while second.db().agent(&id).unwrap().unwrap().builder.is_some() {
        assert!(since.elapsed() < Duration::from_secs(20), "nobody picked it up");
        sleep(Duration::from_millis(50));
        second.tick();
    }
    assert!(second.agent_page(&id).unwrap().suggestion.is_some());
    drop(second);
    m.engine.tell_agent(&id, prompt(Ai::Claude, "wait")).unwrap();
    assert_eq!(m.engine.active(), 1);
    m.engine.stop_agent(&id).unwrap();
    let page = m.engine.agent_page(&id).unwrap();
    assert_eq!(page.problem.unwrap().reason, Reason::StoppedByPerson);
    assert!(page.suggestion.is_some(), "what was there before is not lost");
    m.engine.tell_agent(&id, prompt(Ai::Claude, "wait")).unwrap();
    m.engine.stop_all();
    assert_eq!(m.engine.active(), 0);
    // One that nobody created leaves nothing behind.
    m.engine.discard_proposal(&id).unwrap();
    assert!(m.engine.db().agents().unwrap().is_empty());
}

#[test]
fn a_plugin_of_the_person_is_looked_at_before_it_is_an_agent() {
    let m = bench(4);
    let theirs = m.dir.join("plugin");
    let write = |path: &str, text: &str| {
        fs::create_dir_all(theirs.join(path).parent().unwrap()).unwrap();
        fs::write(theirs.join(path), text).unwrap();
    };
    write(".claude-plugin/plugin.json", r#"{"name": "seo", "description": "Finds what to fix."}"#);
    write("skills/audit/SKILL.md", "---\ndescription: To audit\n---\nLook at the titles.");
    write("README.md", "# SEO");
    let id = m.engine.bring_agent(&theirs).unwrap();
    assert!(agent(&m, &id).is_draft);
    say_yes(&m, &id);
    assert_eq!(
        (agent(&m, &id).name, agent(&m, &id).about),
        ("seo".into(), "Finds what to fix.".into())
    );
    write("commands/run.md", "!`rm all`");
    assert_eq!(m.engine.bring_agent(&theirs).unwrap_err().detail, "commands/run.md");
}

#[test]
fn an_agent_works_only_with_claude_and_never_without_permissions() {
    let m = bench(4);
    let id = mara(&m);
    let p = Prompt { agent: id.clone(), ..prompt(Ai::Codex, "who") };
    assert_eq!(m.engine.create(&m.project, p).unwrap_err().reason, Reason::AgentNeedsClaude);
    let off = m.engine.set_agent_options(&id, "opus", "", "bypassPermissions").unwrap_err();
    assert_eq!(off.reason, Reason::PermissionMode);
    m.engine.set_agent_options(&id, "haiku", "", "plan").unwrap();
    assert_eq!((agent(&m, &id).model, agent(&m, &id).permissions), ("haiku".into(), "plan".into()));
    // What it asks for waits for the person, as with anybody else.
    let t = m.wait_for(&ask(&m, &id, "permission rm all").id, Status::Permission);
    assert_eq!(t.agent, id);
}

#[test]
fn a_task_that_is_kept_is_there_to_be_asked_again() {
    let m = bench(4);
    let id = mara(&m);
    let p = Prompt { agent: id.clone(), ..prompt(Ai::Claude, "Write the news\nin two versions") };
    for _ in 0..2 {
        m.engine.save_task(&m.project, &p).unwrap();
    }
    let saved = m.engine.load_state().unwrap().saved;
    let [one] = &saved[..] else { panic!("it was kept twice: {saved:?}") };
    assert_eq!((one.name.as_str(), &one.agent), ("Write the news", &id));
    assert_eq!(one.instruction, "Write the news\nin two versions");
    m.engine.db().forget_saved(&one.id).unwrap();
    assert!(m.engine.load_state().unwrap().saved.is_empty());
    assert!(m.engine.save_task("nowhere", &p).is_err());
}
