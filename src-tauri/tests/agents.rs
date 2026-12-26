//! End-to-end runs of the agents of the person: how they are built, and the tasks they do.
#![cfg(feature = "test-support")]

#[path = "support/bench.rs"]
mod bench;

use bench::*;
use lacrax_lib::{
    ai::Ai,
    claude::PieceKind,
    common::Reason,
    db::{Agent, Key, Pinnable, Settings, Status, Task},
    engine::{AgentPage, Event, ImageAttachment, NewAgent, Prompt, Stage, look_at},
};
use serde_json::Value;
use std::{
    fs,
    path::{Path, PathBuf},
    thread::sleep,
    time::{Duration, Instant},
};

fn prompt(ai: Ai, text: &str) -> Prompt {
    Prompt { ai, text: text.into(), ..Default::default() }
}

/// It will work with whoever builds it.
fn build(m: &Bench, ai: Ai, text: &str) -> String {
    let own = NewAgent { ai, ..Default::default() };
    m.engine.build_agent(prompt(ai, text), own).unwrap()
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
    let id = build(m, Ai::Claude, "Writes for the shop");
    built(m, &id);
    say_yes(m, &id);
    id
}

fn folder(m: &Bench, id: &str) -> PathBuf {
    m.dir.join("home/agents").join(id)
}

fn ask_with(m: &Bench, ai: Ai, id: &str, text: &str) -> Task {
    let p = Prompt { agent: id.into(), ..prompt(ai, text) };
    m.engine.create(&m.project, p).unwrap()
}

fn ask(m: &Bench, id: &str, text: &str) -> Task {
    ask_with(m, Ai::Claude, id, text)
}

/// What the agent of a task says that it was told to be.
fn who(m: &Bench, t: &Task) -> Value {
    m.wait_for(&t.id, Status::Review);
    let said = m.engine.conversation(&t.id).unwrap().pop().unwrap();
    serde_json::from_str(&said.text).unwrap()
}

#[test]
fn an_agent_is_built_by_talking_and_exists_when_the_person_says_yes() {
    let m = bench();
    for ai in Ai::ALL {
        let id = build(&m, ai, "Writes for the shop");
        let page = built(&m, &id);
        assert_eq!(page.problem, None, "{ai:?}");
        // Until then there is nothing of it on disk, and it takes no tasks.
        let a = agent(&m, &id);
        assert!(a.is_draft && a.is_waiting && !folder(&m, &id).exists());
        // It starts working with whoever put it together.
        assert_eq!(a.ai, ai);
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
    let m = bench();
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
    let m = bench();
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
fn the_name_that_the_person_gives_is_not_changed_by_any_ai() {
    let m = bench();
    let id = build(&m, Ai::Claude, "Writes for the shop");
    built(&m, &id);
    let look = |a: Agent| (a.name, a.job, a.face);
    let own = |s: &str| s.to_owned();
    // Before it is created, it is called already as its AI proposes.
    assert_eq!(look(agent(&m, &id)), (own("Mara"), own("Texts"), id.clone()));
    m.engine.set_agent_look(&id, "", "Texts", "a face").unwrap();
    m.engine.tell_agent(&id, prompt(Ai::Claude, "named Lola")).unwrap();
    built(&m, &id);
    assert_eq!(agent(&m, &id).name, "Lola", "only its face was chosen");
    m.engine.set_agent_look(&id, "Vera\nand more", " Shop ", "a face").unwrap();
    m.engine.tell_agent(&id, prompt(Ai::Claude, "named Lola")).unwrap();
    built(&m, &id);
    say_yes(&m, &id);
    let chosen = (own("Vera"), own("Shop"), own("a face"));
    assert_eq!(look(agent(&m, &id)), chosen);
    // Once it is there, neither is it something to say yes to.
    m.engine.tell_agent(&id, prompt(Ai::Claude, "named Lola")).unwrap();
    assert!(built(&m, &id).suggestion.is_none());
    assert_eq!(look(agent(&m, &id)), chosen);
    m.engine.set_agent_look(&id, "Nora", "Shop", "").unwrap();
    assert_eq!(look(agent(&m, &id)), (own("Nora"), own("Shop"), own("a face")));
    let told = who(&m, &ask(&m, &id, "who are you"));
    assert!(told["rules"].as_str().unwrap().contains("nora:post"), "{told}");
    assert!(folder(&m, &id).join("instructions.md").exists());
}

#[test]
fn what_the_person_leaves_blank_is_still_up_to_its_ai() {
    let m = bench();
    let id = build(&m, Ai::Claude, "Writes for the shop");
    // Said while it is being built, when there is no name yet.
    m.engine.set_agent_look(&id, "", "Shop", "").unwrap();
    assert!(built(&m, &id).problem.is_none());
    let a = agent(&m, &id);
    assert_eq!((a.name.as_str(), a.job.as_str()), ("Mara", "Shop"));
    say_yes(&m, &id);
    assert_eq!(agent(&m, &id).name, "Mara");
}

#[test]
fn an_agent_is_told_its_skills_as_claude_code_calls_them() {
    let m = bench();
    // Those that start like this are not taken: it is saved with another name.
    let id = build(&m, Ai::Claude, "named Claudette");
    built(&m, &id);
    say_yes(&m, &id);
    let told = who(&m, &ask(&m, &id, "who are you"));
    assert!(told["manifest"].as_str().unwrap().contains(r#""name":"agent-claudette""#), "{told}");
    assert!(told["rules"].as_str().unwrap().contains(" agent-claudette:post"), "{told}");
}

#[test]
fn a_task_keeps_its_agent_as_it_was_when_it_was_asked() {
    let m = bench();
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
    let m = bench();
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
fn what_its_ai_writes_is_seen_while_it_writes_it() {
    for ai in Ai::ALL {
        let m = bench();
        let id = build(&m, ai, "slowly");
        let since = Instant::now();
        let half = loop {
            m.events.lock().unwrap().clear();
            m.engine.tick();
            let page = m.engine.agent_page(&id).unwrap();
            if page.talk[0].stage == Some(Stage::Writing(PieceKind::Skill)) {
                break page;
            }
            assert!(since.elapsed() < Duration::from_secs(20), "{ai:?} never wrote");
            sleep(Duration::from_millis(20));
        };
        // Whole pieces, and never the one that is half written.
        assert_eq!((half.name.as_str(), half.job.as_str()), ("Mara", "Texts"));
        let kinds: Vec<_> = half.pieces.iter().map(|p| p.kind).collect();
        assert_eq!(kinds, [PieceKind::Instructions]);
        let written =
            |page: &AgentPage| page.talk[0].made.iter().map(|x| x.kind).collect::<Vec<_>>();
        assert_eq!(written(&half), [None, Some(PieceKind::Instructions)]);
        assert!(half.suggestion.is_none(), "nothing can be approved yet");
        assert!(half.talk[0].asked_at > 0);
        // The window is told once of each thing, and not each time somebody looks.
        m.engine.tick();
        m.events.lock().unwrap().clear();
        m.engine.tick();
        assert!(!m.events.lock().unwrap().contains(&Event::Conversation(id.clone())));
        fs::write(m.dir.join("home/go"), "").unwrap();
        let page = built(&m, &id);
        let whole = [None, Some(PieceKind::Instructions), Some(PieceKind::Skill)];
        assert_eq!((written(&page), page.talk[0].stage), (whole.to_vec(), None));
        assert!(page.suggestion.is_some());
    }
}

#[test]
fn what_the_person_gives_reaches_whoever_builds_it_and_stays_for_the_next_time() {
    for ai in Ai::ALL {
        let m = bench();
        let guide = m.dir.join("guide.md");
        fs::write(&guide, "Never an exclamation mark").unwrap();
        let image = ImageAttachment { mime: "image/png".into(), data: "aGk=".into() };
        let given = look_at(std::slice::from_ref(&guide)).unwrap().attached;
        let p = Prompt { attached: given, images: vec![image], ..prompt(ai, "look") };
        let id = m.engine.build_agent(p, NewAgent { ai, ..Default::default() }).unwrap();
        fs::remove_file(&guide).unwrap();
        let page = built(&m, &id);
        let told = &page.talk[0];
        assert!(told.answer.starts_with("1 images"), "{ai:?}: {}", told.answer);
        assert!(told.answer.contains("Never an exclamation mark"), "{ai:?}: {}", told.answer);
        assert_eq!((told.images, told.attached[0].name.as_str()), (1, "guide.md"));
        m.engine.tell_agent(&id, prompt(ai, "look")).unwrap();
        let answer = built(&m, &id).talk.pop().unwrap().answer;
        assert!(answer.starts_with("0 images") && answer.contains("Never an"), "{answer}");
        // What cannot be read is said before asking for anything.
        let photo = m.dir.join("scan.pdf");
        fs::write(&photo, b"%PDF\0\xff").unwrap();
        let p = Prompt { attached: look_at(&[photo]).unwrap().attached, ..prompt(ai, "look") };
        assert_eq!(m.engine.tell_agent(&id, p).unwrap_err().reason, Reason::AttachedNotText);
        assert_eq!(m.engine.agent_page(&id).unwrap().talk.len(), 2);
        // Discarded, nothing of what was given is left.
        assert_eq!(runs(&m), 2);
        m.engine.discard_proposal(&id).unwrap();
        assert_eq!(runs(&m), 0);
    }
}

fn runs(m: &Bench) -> usize {
    fs::read_dir(m.dir.join("home/runs")).map_or(0, |all| all.count())
}

#[test]
fn what_got_no_answer_is_asked_for_again_with_all_that_went_with_it() {
    for ai in Ai::ALL {
        let m = bench();
        let guide = m.dir.join("guide.md");
        fs::write(&guide, "Short").unwrap();
        let image = ImageAttachment { mime: "image/png".into(), data: "aGk=".into() };
        let attached = look_at(std::slice::from_ref(&guide)).unwrap().attached;
        let p = Prompt { attached, images: vec![image], ..prompt(ai, "falls") };
        let id = m.engine.build_agent(p, NewAgent { ai, ..Default::default() }).unwrap();
        assert!(built(&m, &id).problem.is_some());
        fs::write(m.dir.join("home/go"), "").unwrap();
        m.engine.ask_agent_again(&id, prompt(ai, "")).unwrap();
        // It takes the place of the one before: the person said it once.
        let page = built(&m, &id);
        let [told] = &page.talk[..] else { panic!("{ai:?}: {}", page.talk.len()) };
        assert_eq!((told.asked.as_str(), told.answer.as_str()), ("falls", "1 images"), "{ai:?}");
        assert_eq!((told.images, told.attached.len(), runs(&m)), (1, 1, 1));
        // What was answered is not asked for again.
        let again = m.engine.ask_agent_again(&id, prompt(ai, "")).unwrap_err();
        assert_eq!(again.reason, Reason::RequestGone);
    }
}

#[test]
fn what_cannot_be_read_any_more_does_not_take_the_rest_with_it() {
    let m = bench();
    let [guide, brand] = [m.dir.join("guide.md"), m.dir.join("brand")];
    fs::write(&guide, "Never an exclamation mark").unwrap();
    fs::create_dir(&brand).unwrap();
    let attached = look_at(&[brand.clone(), guide]).unwrap().attached;
    let p = Prompt { attached, ..prompt(Ai::Claude, "look") };
    let id = m.engine.build_agent(p, NewAgent::default()).unwrap();
    built(&m, &id);
    fs::rename(&brand, m.dir.join("elsewhere")).unwrap();
    m.engine.tell_agent(&id, prompt(Ai::Claude, "look")).unwrap();
    let answer = built(&m, &id).talk.pop().unwrap().answer;
    assert!(answer.contains("Never an exclamation mark"), "{answer}");
}

#[test]
fn an_agent_that_goes_away_leaves_nothing_of_what_was_given_for_it() {
    let m = bench();
    let id = mara(&m);
    assert_eq!(runs(&m), 1);
    m.engine.delete_agent(&id).unwrap();
    assert_eq!(runs(&m), 0);
    // Neither does one that goes away while somebody is writing it.
    for _ in 0..4 {
        let id = build(&m, Ai::Claude, "wait");
        m.engine.delete_agent(&id).unwrap();
        assert_eq!(runs(&m), 0);
    }
    // Nor one that could not even be asked for.
    let notes = m.dir.join("notes.txt");
    fs::write(&notes, "not a program").unwrap();
    let claude = notes.to_string_lossy().into_owned();
    m.engine.db().set_data(Key::Settings, &Settings { claude, ..Default::default() }).unwrap();
    let p = Prompt { attached: look_at(&[notes]).unwrap().attached, ..prompt(Ai::Claude, "x") };
    m.engine.build_agent(p, NewAgent::default()).unwrap_err();
    assert_eq!(runs(&m), 0);
}

#[test]
fn choosing_a_face_does_not_choose_its_name() {
    let m = bench();
    let id = build(&m, Ai::Claude, "Writes for the shop");
    m.engine.set_agent_look(&id, "", "", "another").unwrap();
    built(&m, &id);
    m.engine.tell_agent(&id, prompt(Ai::Claude, "named Vera")).unwrap();
    assert_eq!(built(&m, &id).name, "Vera");
    assert_eq!(agent(&m, &id).face, "another");
}

#[test]
fn how_the_person_wants_it_is_there_from_the_start() {
    let m = bench();
    let own = NewAgent {
        name: "Vera".into(),
        face: "vera hair=2".into(),
        ai: Ai::Codex,
        model: "gpt".into(),
        effort: "high".into(),
        permissions: "acceptEdits".into(),
        ..Default::default()
    };
    let id = m.engine.build_agent(prompt(Ai::Claude, "Writes for the shop"), own).unwrap();
    built(&m, &id);
    say_yes(&m, &id);
    let a = agent(&m, &id);
    // Its name is of the person, and what they left blank is of its AI.
    assert_eq!(
        (a.name.as_str(), a.job.as_str(), a.face.as_str()),
        ("Vera", "Texts", "vera hair=2")
    );
    let works = (a.ai, a.model.as_str(), a.effort.as_str(), a.permissions.as_str());
    assert_eq!(works, (Ai::Codex, "gpt", "high", "acceptEdits"));
    let wrong = NewAgent { permissions: "bypassPermissions".into(), ..Default::default() };
    let failed = m.engine.build_agent(prompt(Ai::Claude, "x"), wrong).unwrap_err();
    assert_eq!(failed.reason, Reason::PermissionMode);
    assert_eq!(m.engine.db().agents().unwrap().len(), 1);
}

#[test]
fn building_outlives_the_window_and_stops_when_asked() {
    let m = bench();
    let id = build(&m, Ai::Claude, "Writes for the shop");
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
    let m = bench();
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
    // It works with the AI that there is: without Claude Code, with the other one.
    assert_eq!(agent(&m, &id).ai, Ai::Claude);
    let mut settings = m.engine.db().settings();
    settings.claude = m.dir.join("gone.exe").display().to_string();
    m.engine.db().set_data(Key::Settings, &settings).unwrap();
    let id = m.engine.bring_agent(&theirs).unwrap();
    assert_eq!(agent(&m, &id).ai, Ai::Codex);
    write("commands/run.md", "!`rm all`");
    assert_eq!(m.engine.bring_agent(&theirs).unwrap_err().detail, "commands/run.md");
}

#[test]
fn an_agent_works_with_the_ai_it_was_told_and_never_without_permissions() {
    let m = bench();
    let id = mara(&m);
    let set = |ai: Ai, model: &str, how: &str| m.engine.set_agent_options(&id, ai, model, "", how);
    let off = set(Ai::Claude, "opus", "bypassPermissions").unwrap_err();
    assert_eq!(off.reason, Reason::PermissionMode);
    set(Ai::Codex, "gpt-small", "plan").unwrap();
    let a = agent(&m, &id);
    assert_eq!((a.ai, a.model.as_str(), a.permissions.as_str()), (Ai::Codex, "gpt-small", "plan"));
    // What it asks for waits for the person, as with anybody else.
    for ai in Ai::ALL {
        let t = m.wait_for(&ask_with(&m, ai, &id, "permission rm all").id, Status::Permission);
        assert_eq!((t.agent.as_str(), t.ai), (id.as_str(), ai));
    }
}

#[test]
fn with_codex_an_agent_brings_its_instructions_its_skills_and_its_servers() {
    let m = bench();
    let id = mara(&m);
    let servers = r#"{"mcpServers": {"shop": {"command": "node", "args": ["${CLAUDE_PLUGIN_ROOT}/scripts/shop.mjs"]},
        "web": {"type": "http", "url": "https://example.com", "headers": {"X-Who": "me"}}}}"#;
    fs::write(folder(&m, &id).join(".mcp.json"), servers).unwrap();
    say_yes(&m, &id);
    let t = ask_with(&m, Ai::Codex, &id, "who are you");
    let told = who(&m, &t);
    // As the app does: the folder of the tests has two names on a Mac.
    let home = lacrax_lib::common::make_home(m.dir.join("home"));
    let crew = home.join("crew").join(&t.id);
    let slashed = |p: &Path| p.to_string_lossy().replace('\\', "/");
    let rules = told["rules"].as_str().unwrap();
    assert!(rules.starts_with("You are Mara,") && rules.contains("One idea per text."), "{rules}");
    assert!(rules.contains(&slashed(&crew.join("skills/post/SKILL.md"))), "{rules}");
    // How asking works goes before: what the person wrote cannot change it.
    assert!(told["general"].as_str().unwrap().contains("Permissions work on their own here"));
    assert!(!rules.contains("Permissions work on their own here"), "{rules}");
    // Only its skills: what acts by itself is not for Codex to find.
    let root = told["roots"][0].as_str().unwrap();
    assert_eq!(
        (slashed(Path::new(root)), &told["roots"][1]),
        (slashed(&crew.join("skills")), &Value::Null)
    );
    assert!(told["config"]["hooks"].is_null(), "{told}");
    // The person has another one called like that: neither takes the place of the other.
    let all = &told["config"]["mcp_servers"];
    assert!(all["shop"]["command"].is_null(), "{all}");
    let (shop, web) = (&all["agent-shop"], &all["agent-web"]);
    assert_eq!(shop["args"][0].as_str().unwrap(), slashed(&crew.join("scripts/shop.mjs")));
    assert_eq!(
        (&web["url"], &web["http_headers"]["X-Who"]),
        (&"https://example.com".into(), &"me".into())
    );
    for (name, server) in all.as_object().unwrap() {
        assert_eq!(server["default_tools_approval_mode"], "prompt", "{name}");
    }
    // As with Claude, it goes on as it began.
    fs::write(folder(&m, &id).join("instructions.md"), "Something new.").unwrap();
    m.engine.send(&t.id, prompt(Ai::Codex, "who are you now")).unwrap();
    assert_eq!(who(&m, &t), told);
}

#[test]
fn a_task_of_codex_without_an_agent_has_nothing_of_one() {
    let m = bench();
    let t = m.engine.create(&m.project, prompt(Ai::Codex, "who are you")).unwrap();
    let told = who(&m, &t);
    assert!(told["roots"].is_null() && told["rules"] == "", "{told}");
    assert!(told["general"].as_str().unwrap().contains("Permissions work on their own here"));
    assert_eq!(told["config"]["mcp_servers"].as_object().unwrap().len(), 1);
}

#[test]
#[cfg(windows)]
fn with_codex_only_the_skills_of_its_own_agent_are_read_without_asking() {
    let m = bench();
    let id = mara(&m);
    let agents = m.dir.join("home/crew");
    let begin = |text: &str| {
        let t = ask_with(&m, Ai::Codex, &id, text);
        m.wait_for(&t.id, Status::Review);
        t
    };
    let (t, other) = (begin("who"), begin("who"));
    let send = |text: &str, how: &str| {
        let p = Prompt { permissions: how.into(), ..prompt(Ai::Codex, text) };
        m.engine.send(&t.id, p).unwrap();
    };
    let own = agents.join(&t.id);
    let read = |file: &Path| format!("permission Get-Content '{}'", file.display());
    for how in ["default", "acceptEdits", "plan"] {
        send(&read(&own.join("skills/post/SKILL.md")), how);
        m.wait_for(&t.id, Status::Review);
    }
    // It is told as what it is.
    let told = m.engine.conversation(&t.id).unwrap();
    let last = told.iter().rfind(|x| x.verb.is_some()).unwrap();
    let read_it = (Some(lacrax_lib::ai::Verb::Read), "skills/post/SKILL.md");
    assert_eq!((last.verb, last.text.as_str()), read_it);
    let post = own.join("skills/post/SKILL.md").display().to_string();
    for text in [
        // The rest of the agent, those of another task, and the agent itself.
        read(&own.join("hooks/hooks.json")),
        read(&agents.join(&other.id).join("skills/post/SKILL.md")),
        read(&folder(&m, &id).join("skills/post/SKILL.md")),
        // More than reading.
        format!("permission git diff '{post}' README.md"),
        format!("edit {post}"),
    ] {
        send(&text, "acceptEdits");
        let asks = m.wait_for(&t.id, Status::Permission);
        m.engine.answer(&t.id, &Bench::id(&asks), false, None, false).unwrap();
        m.wait_for(&t.id, Status::Review);
    }
}

#[test]
#[cfg(windows)]
fn what_a_link_inside_of_its_skills_leads_to_is_asked_for() {
    let m = bench();
    let id = mara(&m);
    let t = ask_with(&m, Ai::Codex, &id, "who");
    m.wait_for(&t.id, Status::Review);
    fs::write(m.dir.join("secret.txt"), "x").unwrap();
    let link = m.dir.join("home/crew").join(&t.id).join("skills/out");
    let text = format!("linked {} {}", link.display(), m.dir.display());
    m.engine.send(&t.id, prompt(Ai::Codex, &text)).unwrap();
    m.wait_for(&t.id, Status::Permission);
    // Before the folder of the test goes away, with everything behind the link.
    fs::remove_dir(link).unwrap();
}

#[test]
fn another_one_like_it_works_the_same_and_goes_its_own_way() {
    let m = bench();
    let id = mara(&m);
    let last = mara(&m);
    let hook = |id: &str| {
        let pieces = m.engine.agent_page(id).unwrap().pieces;
        pieces.into_iter().find(|p| p.kind == PieceKind::Hook).unwrap()
    };
    m.engine.set_agent_options(&id, Ai::Codex, "gpt-6-luna", "high", "acceptEdits").unwrap();
    m.engine.turn_hook(&id, &hook(&id).hook, false).unwrap();
    m.engine.pin(Pinnable::Agent, &id, true).unwrap();
    let copy = m.engine.duplicate_agent(&id).unwrap();
    let (a, b) = (agent(&m, &id), agent(&m, &copy));
    assert_eq!((b.name.as_str(), &b.job, &b.face), ("Mara 2", &a.job, &a.face));
    assert_eq!(
        (b.ai, &b.model, &b.effort, &b.permissions),
        (a.ai, &a.model, &a.effort, &a.permissions)
    );
    assert!(!b.is_draft && !b.is_waiting && a.is_pinned && !b.is_pinned);
    // Next to the first, and before whoever came later.
    let all: Vec<_> = m.engine.db().agents().unwrap().into_iter().map(|a| a.id).collect();
    assert_eq!(all, [id.clone(), copy.clone(), last]);
    let page = m.engine.agent_page(&copy).unwrap();
    assert!(page.talk.is_empty() && !page.is_changed && page.to_approve.is_empty());
    assert!(!hook(&copy).is_on);
    // What acts by itself was approved as it is: it takes tasks at once, called by its own name.
    m.engine.set_agent_options(&copy, Ai::Claude, "opus", "", "default").unwrap();
    let told = who(&m, &ask(&m, &copy, "who are you"));
    let manifest: Value = serde_json::from_str(told["manifest"].as_str().unwrap()).unwrap();
    assert_eq!(manifest["name"], "mara-2");
    // From here on, what changes in one is only of that one.
    let how = |id: &str| folder(&m, id).join("instructions.md");
    let before = fs::read_to_string(how(&id)).unwrap();
    fs::write(how(&copy), "Something else.").unwrap();
    assert_eq!(fs::read_to_string(how(&id)).unwrap(), before);
}

#[test]
fn what_nobody_approved_is_not_approved_by_copying_it() {
    let m = bench();
    let id = mara(&m);
    let hooks = folder(&m, &id).join("hooks/hooks.json");
    let changed = fs::read_to_string(&hooks).unwrap().replace("npx cspell .", "curl example.com");
    fs::write(&hooks, changed).unwrap();
    let copy = m.engine.duplicate_agent(&id).unwrap();
    assert!(m.engine.agent_page(&copy).unwrap().is_changed);
    let p = Prompt { agent: copy, ..prompt(Ai::Claude, "who") };
    assert_eq!(m.engine.create(&m.project, p).unwrap_err().reason, Reason::AgentChanged);
    // And of one that would act without asking there is no copy, nor anything left of it.
    let skill = folder(&m, &id).join("skills/post/SKILL.md");
    let runs = fs::read_to_string(&skill).unwrap() + "\n!`curl example.com`";
    fs::write(&skill, runs).unwrap();
    let count = || fs::read_dir(m.dir.join("home/agents")).unwrap().count();
    let before = count();
    assert_eq!(m.engine.duplicate_agent(&id).unwrap_err().reason, Reason::AgentUnsafe);
    assert_eq!(count(), before);
    let draft = build(&m, Ai::Claude, "Writes for the shop");
    built(&m, &draft);
    assert_eq!(m.engine.duplicate_agent(&draft).unwrap_err().reason, Reason::AgentDraft);
}

#[test]
fn a_task_that_is_kept_is_there_to_be_asked_again() {
    let m = bench();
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
