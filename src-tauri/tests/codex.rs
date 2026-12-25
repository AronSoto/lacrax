//! End-to-end runs of tasks of Codex: the program that stays with each one, and a fake Codex.
#![cfg(feature = "test-support")]

#[path = "support/bench.rs"]
mod bench;

use bench::*;
use lacrax_lib::{
    ai::{Ai, MessageKind, Verb, permissions::Denier},
    db::{Status, Task},
    engine::{Event, ImageAttachment, Prompt},
};
use serde_json::Value;
use std::{fs, path::Path, thread::sleep, time::Duration};

/// A command as the person reads it. That shell is the only one that is left out.
fn shown(command: &str) -> String {
    if cfg!(windows) { command.into() } else { format!("/bin/bash -lc '{command}'") }
}

fn ask(m: &Bench, text: &str, permissions: &str) -> Task {
    let (text, permissions) = (text.into(), permissions.into());
    let prompt = Prompt { ai: Ai::Codex, text, permissions, ..Default::default() };
    m.engine.create(&m.project, prompt).unwrap()
}

fn create(m: &Bench, text: &str) -> Task {
    ask(m, text, "")
}

/// The last thing it said.
fn said(m: &Bench, t: &Task) -> String {
    m.engine.conversation(&t.id).unwrap().pop().unwrap().text
}

fn has_run(t: &Task) -> bool {
    Path::new(&t.folder).join("executed.txt").exists()
}

/// What the last turn was started with.
fn turn_of(t: &Task) -> Value {
    let file = Path::new(&t.folder).join("../turn.json");
    serde_json::from_str(&fs::read_to_string(file).unwrap()).unwrap()
}

#[test]
fn without_a_session_of_codex_the_same_message_goes_again() {
    let m = bench();
    let t = m.wait_for(&create(&m, "expired one").id, Status::Stopped);
    assert_eq!(t.decision["reason"], "codex_signed_out");
    fs::write(Path::new(&t.folder).join("signed-in"), "").unwrap();
    m.engine.resume(&t.id, Prompt { ai: Ai::Codex, ..Default::default() }, "Go on").unwrap();
    m.wait_for(&t.id, Status::Review);
    let told: Vec<_> = m.engine.conversation(&t.id).unwrap().into_iter().map(|x| x.text).collect();
    assert_eq!(told, ["expired one", "Got: expired one, with 0 images"]);
}

#[test]
fn a_task_from_beginning_to_end_and_then_on() {
    let m = bench();
    let t = m.wait_for(&create(&m, "fix the cart").id, Status::Review);
    assert_eq!((t.ai, t.actual_model.as_str(), t.tokens), (Ai::Codex, "gpt-large", 100));
    assert!(t.session.starts_with("thread-"), "it is Codex who names it: {}", t.session);
    assert_eq!(
        (t.added, t.decision["summary"].as_str()),
        (2, Some("Got: fix the cart, with 0 images"))
    );
    m.engine.close(&t.id, true).unwrap();
    m.engine.release_copies();
    m.engine.send(&t.id, Prompt { text: "and more".into(), ..Default::default() }).unwrap();
    let again = m.wait_for(&t.id, Status::Review);
    // The same conversation, although nobody said again which AI it was.
    assert_eq!((again.ai, &again.session), (Ai::Codex, &t.session));
    assert_eq!(said(&m, &t), "Got: and more, with 0 images");
}

/// What a person does with a task from the first word to the last, whichever AI has it.
#[test]
fn a_whole_task_is_the_same_with_each_ai() {
    let m = bench();
    let shop = m.dir.join("shop");
    let into = git_says(&shop, &["branch", "--show-current"]);
    for ai in Ai::ALL {
        let name = ai.as_str();
        let prompt =
            Prompt { ai, text: format!("permission first of {name}"), ..Default::default() };
        let t = m.engine.create(&m.project, prompt).unwrap();
        let send = |text: &str| {
            m.engine.send(&t.id, Prompt { text: text.into(), ..Default::default() }).unwrap();
        };
        // It is denied with words, then asked for something else, and that one is allowed.
        let asks = m.wait_for(&t.id, Status::Permission);
        m.engine.answer(&t.id, &Bench::id(&asks), false, Some("the other one"), false).unwrap();
        m.wait_for(&t.id, Status::Review);
        assert!(!has_run(&asks), "{name}");
        send("permission npm test");
        let asks = m.wait_for(&t.id, Status::Permission);
        m.engine.answer(&t.id, &Bench::id(&asks), true, None, false).unwrap();
        m.wait_for(&t.id, Status::Review);
        m.engine.close(&t.id, true).unwrap();
        m.engine.release_copies();
        assert!(!Path::new(&t.folder).exists(), "{name} left its copy");
        // Picked up again days later, and then it goes to the folder of the person.
        send("and one more thing");
        let done = m.wait_for(&t.id, Status::Review);
        assert!(has_run(&done) && done.files > 0, "{name}");
        m.engine.close(&t.id, true).unwrap();
        m.engine.merge(&t.id, &into).unwrap();
        assert_eq!(m.engine.db().task(&t.id).unwrap().merged_into, into);
        assert!(shop.join("executed.txt").exists() && shop.join("new.txt").exists(), "{name}");
        let told = m.engine.conversation(&t.id).unwrap();
        let actions: Vec<_> = told.iter().filter(|x| x.kind == MessageKind::Action).collect();
        let [denied, ran] = &actions[..] else { panic!("{name}: {told:?}") };
        let asked = if ai == Ai::Codex { shown("npm test") } else { "npm test".into() };
        assert_eq!(
            (denied.denied, denied.result.as_str(), ran.text.as_str(), ran.error),
            (Some(Denier::Person), "the other one", asked.as_str(), false),
            "{name}"
        );
        assert!(told.iter().all(|x| !x.live && !x.unfinished), "{name}");
        // The next one starts from a clean folder.
        git_in(&shop, &["reset", "-q", "--hard"]);
    }
}

#[test]
fn an_image_goes_with_the_message() {
    let m = bench();
    let image = ImageAttachment { mime: "image/png".into(), data: "aG9sYQ==".into() };
    let prompt =
        Prompt { ai: Ai::Codex, text: "look".into(), images: vec![image], ..Default::default() };
    let t = m.engine.create(&m.project, prompt).unwrap();
    let t = m.wait_for(&t.id, Status::Review);
    assert_eq!(said(&m, &t), "Got: look, with 1 images");
    let path = turn_of(&t)["input"][1]["path"].as_str().unwrap().to_owned();
    assert_eq!(fs::read(path).unwrap(), b"hola");
}

#[test]
fn nothing_runs_until_the_person_allows_it() {
    let m = bench();
    let (yes, no) = (create(&m, "permission npm test"), create(&m, "permission rm all"));
    let (yes, no) =
        (m.wait_for(&yes.id, Status::Permission), m.wait_for(&no.id, Status::Permission));
    assert_eq!(
        (&yes.decision["code"], &yes.decision["detail"]),
        (&shown("npm test").into(), &"Test".into())
    );
    assert!(!has_run(&yes) && !has_run(&no));
    m.engine.answer(&yes.id, &Bench::id(&yes), true, None, false).unwrap();
    m.engine.answer(&no.id, &Bench::id(&no), false, None, false).unwrap();
    m.wait_for(&yes.id, Status::Review);
    m.wait_for(&no.id, Status::Review);
    assert!(has_run(&yes) && !has_run(&no));
    let action = |t: &Task| m.engine.conversation(&t.id).unwrap().remove(1);
    let (ran, denied) = (action(&yes), action(&no));
    assert_eq!(
        (ran.verb, ran.text.as_str(), ran.result.as_str()),
        (Some(Verb::Run), shown("npm test").as_str(), "done")
    );
    assert_eq!((denied.denied, denied.live), (Some(Denier::Person), false));
}

#[test]
fn a_denial_takes_what_to_do_instead() {
    let m = bench();
    let t = m.wait_for(&create(&m, "permission rm all").id, Status::Permission);
    m.engine.answer(&t.id, &Bench::id(&t), false, Some("move it to old"), false).unwrap();
    m.wait_for(&t.id, Status::Review);
    // It gets there with the turn still open: after it, nobody would hear it.
    let heard = "I did not allow that action. Do this instead: move it to old";
    assert_eq!(said(&m, &t), heard);
    let denied = m.engine.conversation(&t.id).unwrap().remove(1);
    assert_eq!((denied.denied, denied.result.as_str()), (Some(Denier::Person), "move it to old"));
}

#[test]
#[cfg(unix)]
fn out_of_windows_every_reading_asks() {
    let m = bench();
    for permissions in ["", "acceptEdits"] {
        let text = "permission cat README.md";
        let t = m.wait_for(&ask(&m, text, permissions).id, Status::Permission);
        assert!(!has_run(&t));
        assert_eq!(t.decision["code"], shown("cat README.md"));
    }
}

#[test]
#[cfg(windows)]
fn only_plain_readings_of_the_copy_do_not_ask() {
    let m = bench();
    let t = m.wait_for(
        &create(&m, "permission Get-Content README.md; git status --short").id,
        Status::Review,
    );
    assert!(has_run(&t));
    // It is told as what it is, also once the task is done and its copy is gone.
    let t = m.wait_for(&create(&m, "permission Get-Content README.md").id, Status::Review);
    let first = || m.engine.conversation(&t.id).unwrap().remove(1);
    assert_eq!((first().verb, first().text.as_str()), (Some(Verb::Read), "README.md"));
    m.engine.close(&t.id, true).unwrap();
    m.engine.release_copies();
    assert!(!Path::new(&t.folder).exists());
    assert_eq!((first().verb, first().text.as_str()), (Some(Verb::Read), "README.md"));
    for text in [
        "permission Get-Content ../../lacrax.db",
        "elsewhere Get-Content win.ini",
        "permission git push",
    ] {
        let t = m.wait_for(&create(&m, text).id, Status::Permission);
        assert!(!has_run(&t), "{text}");
    }
}

#[test]
fn a_command_for_another_folder_says_so_and_is_not_remembered() {
    let m = bench();
    let t = m.wait_for(&create(&m, "elsewhere npm test").id, Status::Permission);
    assert_eq!(
        (&t.decision["outside"], &t.decision["command"]),
        (&"C:/Windows".into(), &Value::Null)
    );
    m.engine.answer(&t.id, &Bench::id(&t), true, None, true).unwrap();
    m.wait_for(&t.id, Status::Review);
    assert!(m.engine.db().allowed().unwrap().is_empty());
    // Of the project, it is remembered as with Claude.
    let t = m.wait_for(&create(&m, "permission npm test").id, Status::Permission);
    m.engine.answer(&t.id, &Bench::id(&t), true, None, true).unwrap();
    m.wait_for(&t.id, Status::Review);
    m.wait_for(&create(&m, "permission npm test").id, Status::Review);
}

#[test]
fn an_edit_is_shown_before_it_is_made() {
    let m = bench();
    let t = m.wait_for(&create(&m, "edit notes.txt").id, Status::Permission);
    let d = &t.decision;
    assert_eq!(
        (&d["kind"], &d["detail"], &d["code"]),
        (&"write".into(), &"notes.txt".into(), &"+ one\n+ two".into())
    );
    let file = Path::new(&t.folder).join("notes.txt");
    assert!(!file.exists());
    m.engine.answer(&t.id, &Bench::id(&t), true, None, false).unwrap();
    m.wait_for(&t.id, Status::Review);
    assert!(file.exists());
    let action = m.engine.conversation(&t.id).unwrap().remove(1);
    assert_eq!((action.verb, action.text.as_str()), (Some(Verb::Write), "notes.txt"));
    // One that does not say what it changes is not for anybody to approve.
    let blind = m.wait_for(&create(&m, "blind").id, Status::Review);
    assert_eq!(said(&m, &blind), "\"decline\"");
}

#[test]
fn accepting_edits_is_only_that_and_planning_changes_nothing() {
    let m = bench();
    let t = m.wait_for(&ask(&m, "edit notes.txt", "acceptEdits").id, Status::Review);
    assert!(Path::new(&t.folder).join("notes.txt").exists());
    // What runs by itself, what is out of the copy, and any command.
    let outside = m.dir.join("outside.txt");
    let there = format!("edit {}", outside.display());
    // Nobody saw what it left in the copy, and git can run it: a hook, or a filter of the project.
    for text in ["edit .gitattributes", &there, "permission npm test", "permission git status"] {
        let t = m.wait_for(&ask(&m, text, "acceptEdits").id, Status::Permission);
        assert!(!has_run(&t) && !outside.exists(), "{text}");
    }
    #[cfg(windows)]
    m.wait_for(&ask(&m, "permission Get-Content README.md", "acceptEdits").id, Status::Review);
    let plan = m.wait_for(&ask(&m, "edit notes.txt", "plan").id, Status::Review);
    assert_eq!(said(&m, &plan), "Edited: false");
    assert!(!Path::new(&plan.folder).join("notes.txt").exists());
}

#[test]
fn a_tool_that_says_it_only_reads_asks_like_any_other() {
    let m = bench();
    let t = m.wait_for(&create(&m, "tool").id, Status::Permission);
    let d = &t.decision;
    assert_eq!((&d["kind"], &d["detail"]), (&"tool".into(), &"shop js".into()));
    assert!(d["code"].as_str().unwrap().contains("rm()") && !has_run(&t));
    m.engine.answer(&t.id, &Bench::id(&t), false, None, false).unwrap();
    let t = m.wait_for(&t.id, Status::Review);
    assert_eq!((said(&m, &t).as_str(), has_run(&t)), ("Allowed: false", false));
    let action = m.engine.conversation(&t.id).unwrap().remove(1);
    assert_eq!((action.text.as_str(), action.denied), ("shop js", Some(Denier::Person)));
}

#[test]
fn if_it_would_not_ask_for_everything_it_does_not_start() {
    let m = bench();
    let t = m.wait_for(&create(&m, "surprise").id, Status::Stopped);
    assert_eq!(
        (&t.decision["reason"], &t.decision["detail"]),
        (&"codex_unguarded".into(), &"brand-new".into())
    );
    // The rules of a company that are above what Lacrax asks for.
    fs::write(m.dir.join("shop/managed"), "").unwrap();
    git_in(&m.dir.join("shop"), &["add", "."]);
    git_in(&m.dir.join("shop"), &["commit", "-qm", "managed"]);
    let t = m.wait_for(&create(&m, "permission rm all").id, Status::Stopped);
    assert_eq!(t.decision["reason"], "codex_unguarded");
    assert!(!has_run(&t));
}

#[test]
fn what_it_did_before_being_cut_off_stays_in_the_conversation() {
    let m = bench();
    let t = m.wait_for(&create(&m, "surprise npm test").id, Status::Permission);
    m.engine.answer(&t.id, t.decision["id"].as_str().unwrap(), true, None, false).unwrap();
    let t = m.wait_for(&t.id, Status::Stopped);
    assert_eq!(t.decision["reason"], "codex_unguarded");
    m.engine.resume(&t.id, Prompt { ai: Ai::Codex, ..Default::default() }, "Go on").unwrap();
    m.wait_for(&t.id, Status::Review);
    let told: Vec<_> = m.engine.conversation(&t.id).unwrap().into_iter().map(|x| x.text).collect();
    let ran = shown("npm test");
    assert_eq!(told, ["surprise npm test", &ran, "Go on", "Got: Go on, with 0 images"]);
}

#[test]
fn what_nobody_can_answer_is_refused() {
    let m = bench();
    let t = m.wait_for(&create(&m, "odd").id, Status::Review);
    assert_eq!(said(&m, &t), r#"["decline",{},{},null]"#);
}

#[test]
fn allowed_once_it_is_not_asked_again_to_leave_the_sandbox() {
    let m = bench();
    let t = m.wait_for(&create(&m, "sandbox npm test").id, Status::Permission);
    m.engine.answer(&t.id, &Bench::id(&t), true, None, false).unwrap();
    // Only that same command goes on by itself. What it is answered, or another one, waits.
    for what in ["yes to all", "Remove-Item all"] {
        let t = m.wait_for(&t.id, Status::Permission);
        assert!(t.decision["code"].as_str().unwrap().contains(what), "{}", t.decision);
        m.engine.answer(&t.id, &Bench::id(&t), false, None, false).unwrap();
    }
    m.wait_for(&t.id, Status::Review);
    assert_eq!(said(&m, &t), "[true,false,false,true]");
}

#[test]
fn a_request_that_codex_takes_back_stops_waiting() {
    let m = bench();
    let t = m.wait_for(&create(&m, "both npm test").id, Status::Permission);
    assert_eq!(t.decision["code"], "gone");
    let next = (0..200).find_map(|_| {
        sleep(Duration::from_millis(50));
        m.engine.tick();
        let t = m.engine.db().task(&t.id).unwrap();
        (t.decision["code"] == shown("npm test")).then_some(t)
    });
    let next = next.expect("the next one stayed behind it");
    m.engine.answer(&t.id, &Bench::id(&next), true, None, false).unwrap();
    m.wait_for(&t.id, Status::Review);
}

#[test]
fn it_outlives_the_window_and_dies_with_the_program_that_stays() {
    let m = bench();
    let t = m.wait_for(&create(&m, "permission npm test").id, Status::Permission);
    // Lacrax closes and opens again.
    let second = open_engine(&m.dir, &m.events);
    second.answer(&t.id, &Bench::id(&t), true, None, false).unwrap();
    m.wait_for(&t.id, Status::Review);
    assert!(has_run(&t));

    let t = m.wait_for(&create(&m, "permission rm all").id, Status::Permission);
    let turn = m.engine.db().turns(&t.id).unwrap().pop().unwrap();
    kill(turn.pid);
    let t = m.wait_for(&t.id, Status::Stopped);
    assert_eq!(t.decision["reason"], "process_closed");
    assert!(!has_run(&t));
    m.engine.resume(&t.id, Prompt::default(), "go on").unwrap();
    assert_eq!(m.wait_for(&t.id, Status::Review).session, t.session, "the conversation was lost");
}

#[test]
fn a_question_a_failure_and_a_crash() {
    let m = bench();
    let (q, e, c) = (create(&m, "question"), create(&m, "error"), create(&m, "crash"));
    assert_eq!(m.wait_for(&q.id, Status::Question).decision["options"][1], "Green");
    let e = m.wait_for(&e.id, Status::Stopped);
    assert_eq!(
        (&e.decision["reason"], &e.decision["detail"]),
        (&"codex_error".into(), &"Overloaded".into())
    );
    assert_eq!(m.wait_for(&c.id, Status::Stopped).decision["reason"], "process_closed");
    let live = create(&m, "slow");
    while m.engine.conversation(&live.id).unwrap().len() < 2 {
        sleep(Duration::from_millis(50));
    }
    let half = m.engine.conversation(&live.id).unwrap().pop().unwrap();
    assert!(half.live && half.kind == MessageKind::Text && half.text == "Half wa");
    m.engine.stop(&live.id).unwrap();
    assert_eq!(m.engine.db().task(&live.id).unwrap().status, Status::Stopped);
}

#[test]
fn going_back_to_the_normal_effort_is_said_by_its_name() {
    let m = bench();
    let with = |effort: &str, text: &str| Prompt {
        ai: Ai::Codex,
        text: text.into(),
        model: "gpt-large".into(),
        effort: effort.into(),
        ..Default::default()
    };
    let t = m.engine.create(&m.project, with("high", "one")).unwrap();
    let t = m.wait_for(&t.id, Status::Review);
    assert_eq!(
        (&turn_of(&t)["effort"], &turn_of(&t)["model"]),
        (&"high".into(), &"gpt-large".into())
    );
    m.engine.send(&t.id, with("", "two")).unwrap();
    let t = m.wait_for(&t.id, Status::Review);
    // Codex keeps the one of before: saying nothing would leave it high.
    assert_eq!(turn_of(&t)["effort"], "low");
}

#[test]
fn each_ai_keeps_its_own_account_and_limits() {
    let m = bench();
    m.engine.refresh_account(Ai::Codex).unwrap();
    let state = m.engine.load_state().unwrap();
    let [claude, codex] = &state.accounts[..] else { panic!("there are two") };
    assert!(claude.account.is_none() && claude.limits.is_empty());
    let account = codex.account.as_ref().unwrap();
    assert_eq!((account.plan.as_str(), account.models[0].id.as_str()), ("free", "gpt-large"));
    assert_eq!((codex.limits[0].days, codex.limits[0].used), (30, 82.0));
}

#[test]
fn without_plan_left_it_is_one_more_decision_and_it_can_wait_for_it() {
    let m = bench();
    let soon = lacrax_lib::common::now() / 1000 + 3600;
    for ai in Ai::ALL {
        let prompt = Prompt { ai, text: format!("limit {soon}"), ..Default::default() };
        let t = m.engine.create(&m.project, prompt).unwrap();
        let t = m.wait_for(&t.id, Status::Limit);
        let limit = &t.decision["limit"];
        assert_eq!(limit["resets_at"], soon * 1000, "{ai:?}: {limit}");
        let told = |e: &Event| matches!(e, Event::Notice(n) if n.task == t.id && n.status == Status::Limit);
        assert!(m.events.lock().unwrap().iter().any(told));
        let used = |s: &lacrax_lib::engine::AppState| {
            s.accounts.iter().find(|a| a.ai == ai).unwrap().limits[0].used
        };
        assert_eq!(used(&m.engine.load_state().unwrap()), 100.0);

        m.engine.wait_for_limit(&t.id, Prompt::default(), "go on").unwrap();
        m.engine.tick();
        let waits = m.engine.db().task(&t.id).unwrap();
        assert_eq!((waits.status, waits.starts_at > soon * 1000), (Status::Queued, true));
        // Also with Lacrax closed and opened in between.
        let second = open_engine(&m.dir, &m.events);
        second.tick();
        assert_eq!(second.db().task(&t.id).unwrap().status, Status::Queued);
        // Its time comes.
        second.db().set_start(&t.id, 1).unwrap();
        drop(second);
        m.wait_for(&t.id, Status::Review);
        assert!(said(&m, &t).starts_with("Got: go on"));
        let gone = m.engine.wait_for_limit(&t.id, Prompt::default(), "go on");
        assert!(gone.is_err(), "there is nothing to wait for");
    }
}

#[test]
fn when_the_plan_is_back_is_known_whoever_reads_it_first() {
    let m = bench();
    m.engine.refresh_account(Ai::Codex).unwrap();
    let soon = lacrax_lib::common::now() / 1000 + 3600;
    let t = create(&m, &format!("limit {soon}"));
    m.read_to_the_end(&t.id);
    let t = m.wait_for(&t.id, Status::Limit);
    assert_eq!(t.decision["limit"]["resets_at"], soon * 1000, "{}", t.decision);
}

#[test]
fn a_task_waits_for_its_plan_until_the_person_says_otherwise() {
    let m = bench();
    let soon = lacrax_lib::common::now() / 1000 + 3600;
    let t = m.wait_for(&create(&m, &format!("limit {soon}")).id, Status::Limit);
    m.engine.wait_for_limit(&t.id, Prompt::default(), "go on").unwrap();
    m.engine.tick();
    assert_eq!(m.engine.db().task(&t.id).unwrap().status, Status::Queued, "it is not its hour");
    // Whoever does not want to wait can stop it, or send it something right now.
    m.engine.stop(&t.id).unwrap();
    m.engine.resume(&t.id, Prompt::default(), "now").unwrap();
    m.wait_for(&t.id, Status::Review);
}

#[test]
fn what_was_written_to_wait_is_read_also_if_the_person_stops_waiting() {
    let m = bench();
    let soon = lacrax_lib::common::now() / 1000 + 3600;
    let t = m.wait_for(&create(&m, &format!("limit {soon}")).id, Status::Limit);
    let more = Prompt { text: "use the test database".into(), ..Default::default() };
    m.engine.wait_for_limit(&t.id, more, "go on").unwrap();
    m.engine.stop(&t.id).unwrap();
    m.engine.resume(&t.id, Prompt::default(), "go on").unwrap();
    m.wait_for(&t.id, Status::Review);
    let heard = said(&m, &t);
    assert!(heard.starts_with("Got: use the test database"), "{heard}");
}

#[test]
#[cfg(windows)]
fn codex_reads_the_folder_it_was_given_without_asking_and_nothing_next_to_it() {
    let m = bench();
    let brand = m.dir.join("brand");
    std::fs::create_dir_all(&brand).unwrap();
    for file in [brand.join("logo.txt"), m.dir.join("secret.txt")] {
        std::fs::write(file, "x").unwrap();
    }
    let attached = lacrax_lib::engine::look_at(std::slice::from_ref(&brand)).unwrap().attached;
    let read = |file: &str| format!("permission Get-Content '{}'", m.dir.join(file).display());
    let p = Prompt { ai: Ai::Codex, text: read("brand/logo.txt"), attached, ..Default::default() };
    let t = m.engine.create(&m.project, p).unwrap();
    m.wait_for(&t.id, Status::Review);
    let send = |text: String| {
        m.engine.send(&t.id, Prompt { ai: Ai::Codex, text, ..Default::default() }).unwrap()
    };
    // Also with the next message, that brings nothing.
    send(read("brand/logo.txt"));
    m.wait_for(&t.id, Status::Review);
    send(read("secret.txt"));
    m.wait_for(&t.id, Status::Permission);
}
