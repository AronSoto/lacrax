//! End-to-end runs with real processes and a fake Claude.
#![cfg(feature = "test-support")]

#[path = "support/bench.rs"]
mod bench;

use bench::*;
use lacrax_lib::{
    ai::{Ai, MessageKind, Verb, permissions::Denier},
    common::{Reason, Res},
    db::{Key, ModelRecord, Settings, Status, Task},
    engine::{Engine, Event, ImageAttachment, Prompt, look_at},
    git::{Fit, Work},
    github::{Connection, Github, PullState, PullTarget},
};
use serde_json::{Value, json};
use std::{
    fs,
    path::{Path, PathBuf},
    sync::{Barrier, mpsc},
    thread::sleep,
    time::{Duration, Instant, SystemTime},
};

#[test]
fn finishes_and_shows_changes() {
    let m = bench();
    let t = m.create("arregla el título\ncon detalle");
    let t = m.wait_for(&t.id, Status::Review);
    assert_eq!(
        (t.title.as_str(), t.branch.as_str(), t.actual_model.as_str()),
        ("arregla el título", "lacrax/arregla-el-titulo", "fake-claude-1")
    );
    assert_eq!((t.added, t.removed, t.tokens), (3, 1, 100));
    let c = Work::Copy(Path::new(&t.folder));
    let paths: Vec<_> =
        c.changes(&t.base).unwrap().into_iter().map(|c| (c.path, c.added, c.removed)).collect();
    assert_eq!(paths, [("README.md".to_string(), 1, 1), ("new.txt".to_string(), 2, 0)]);
    let d = c.diff(&t.base, "README.md").unwrap();
    assert_eq!(
        d.iter().map(|l| (l.sign, l.n)).collect::<Vec<_>>(),
        [('@', None), ('-', None), ('+', Some(1))]
    );
    assert_eq!(c.diff(&t.base, "new.txt").unwrap().len(), 2);
    assert_eq!(c.files().unwrap(), ["README.md", "new.txt"]);
    // The original repo is left alone.
    assert_eq!(fs::read_to_string(m.dir.join("shop/README.md")).unwrap().trim(), "# Shop");
    let thread = m.engine.conversation(&t.id).unwrap();
    assert_eq!(
        thread.iter().map(|x| x.kind).collect::<Vec<_>>(),
        [MessageKind::User, MessageKind::Text]
    );
    m.engine.close(&t.id, true).unwrap();
    assert_eq!(m.engine.db().task(&t.id).unwrap().status, Status::Done);
}

#[test]
fn the_account_is_known_before_any_task_and_each_answer_brings_it_up_to_date() {
    let m = bench();
    assert!(m.engine.load_state().unwrap().accounts[0].account.is_none());
    m.engine.refresh_account(Ai::Claude).unwrap();
    let mut s = m.engine.load_state().unwrap();
    let account = s.accounts.remove(0).account.unwrap();
    assert_eq!((account.email.as_str(), account.plan.as_str()), ("someone@example.com", "Max"));
    assert_eq!(account.models[0].efforts, ["low", "high"]);
    let used = |m: &Bench| -> Vec<(String, i64)> {
        let limits = m.engine.load_state().unwrap().accounts.remove(0).limits;
        limits.into_iter().map(|l| (l.kind, l.used.round() as i64)).collect()
    };
    assert_eq!(used(&m), [("session".into(), 20), ("weekly_scoped".into(), 5)]);
    let t = m.wait_for(&m.create("fix it").id, Status::Review);
    let known = [("session".into(), 55), ("weekly_all".into(), 29), ("weekly_scoped".into(), 5)];
    assert_eq!(used(&m), known);
    // It needed one instruction, and only counts once the person says it is done.
    assert!(m.engine.db().model_records().unwrap().is_empty());
    m.engine.close(&t.id, true).unwrap();
    let record = ModelRecord { model: "fake-claude-1".into(), tasks: 1, first_try: 1 };
    assert_eq!(m.engine.db().model_records().unwrap(), [record]);
    m.engine.send(&t.id, Prompt { text: "and more".into(), ..Default::default() }).unwrap();
    m.wait_for(&t.id, Status::Review);
    m.engine.close(&t.id, true).unwrap();
    assert_eq!(m.engine.db().model_records().unwrap()[0].first_try, 0);
}

#[test]
fn claude_code_brings_its_own_new_version_or_says_why_not() {
    let m = bench();
    m.engine.update_program(Ai::Claude).unwrap();
    fs::write(m.dir.join("home/offline"), "").unwrap();
    let problem = m.engine.update_program(Ai::Claude).unwrap_err();
    assert_eq!(problem.reason, Reason::ClaudeNotUpdated);
    assert_eq!(problem.detail, "Unable to fetch latest version");
}

#[test]
fn what_is_left_of_the_plan_is_learned_also_if_the_window_reads_it_first() {
    let m = bench();
    let t = m.create("fix it");
    m.read_to_the_end(&t.id);
    m.wait_for(&t.id, Status::Review);
    let limits = m.engine.load_state().unwrap().accounts.remove(0).limits;
    assert_eq!(limits.iter().map(|l| l.used.round()).collect::<Vec<_>>(), [55.0, 29.0]);
}

#[test]
fn a_notice_is_old_once_the_person_has_answered() {
    let m = bench();
    let t = m.wait_for(&m.create("permission echo hi").id, Status::Permission);
    let told = |m: &Bench| {
        let events = m.events.lock().unwrap();
        events
            .iter()
            .filter_map(|e| match e {
                Event::Notice(n) if n.task == t.id => Some(format!("asks from {}", n.project)),
                Event::Settled(id) if *id == t.id => Some("settled".into()),
                _ => None,
            })
            .collect::<Vec<_>>()
    };
    assert_eq!(told(&m), ["settled", "asks from shop"]);
    m.engine.answer(&t.id, &Bench::id(&t), true, None, false).unwrap();
    assert_eq!(told(&m), ["settled", "asks from shop", "settled"]);
    m.wait_for(&t.id, Status::Review);
    m.engine.close(&t.id, true).unwrap();
    assert_eq!(told(&m)[3..], ["settled", "asks from shop", "settled"]);
}

#[test]
fn what_ended_is_new_until_the_person_opens_it() {
    let m = bench();
    let t = m.wait_for(&m.create("fix it").id, Status::Review);
    assert!(!t.is_seen);
    m.events.lock().unwrap().clear();
    let see = || {
        m.engine.see(&t.id).unwrap();
        m.engine.db().task(&t.id).unwrap()
    };
    let seen = see();
    assert!(seen.is_seen && seen.since == t.since && seen.status == Status::Review);
    see();
    assert_eq!(*m.events.lock().unwrap(), [Event::Tasks], "seen again, it says nothing");
    // Looking around does not make it old, and one more answer is new again.
    m.engine.tick();
    assert!(m.engine.db().task(&t.id).unwrap().is_seen);
    m.engine.send(&t.id, Prompt { text: "and more".into(), ..Default::default() }).unwrap();
    assert!(!m.wait_for(&t.id, Status::Review).is_seen);
}

#[test]
fn what_the_person_let_through_is_told_apart() {
    let m = bench();
    let t = m.wait_for(&m.create("permission echo hi").id, Status::Permission);
    let action = |id: &str| {
        let all = m.engine.conversation(id).unwrap();
        all.into_iter().find(|x| x.kind == MessageKind::Action).unwrap()
    };
    assert!(!action(&t.id).allowed);
    m.engine.answer(&t.id, &Bench::id(&t), true, None, false).unwrap();
    m.wait_for(&t.id, Status::Review);
    let done = action(&t.id);
    assert!(done.allowed && done.denied.is_none());
    let t = m.wait_for(&m.create("permission echo no").id, Status::Permission);
    m.engine.answer(&t.id, &Bench::id(&t), false, None, false).unwrap();
    m.wait_for(&t.id, Status::Review);
    assert_eq!((action(&t.id).allowed, action(&t.id).denied), (false, Some(Denier::Person)));
}

#[test]
fn stopping_a_task_takes_away_what_it_was_asking() {
    let m = bench();
    let t = m.wait_for(&m.create("permission echo hi").id, Status::Permission);
    m.events.lock().unwrap().clear();
    m.engine.stop(&t.id).unwrap();
    // First the old one, whether or not the window lets the new one out.
    let events = m.events.lock().unwrap();
    let at = |f: &dyn Fn(&Event) -> bool| events.iter().position(f).unwrap();
    assert!(
        at(&|e| matches!(e, Event::Settled(id) if *id == t.id))
            < at(&|e| matches!(e, Event::Notice(_)))
    );
}

/// Commits some files in the person's repo, and leaves others without committing.
fn fill(repo: &Path, committed: &[(&str, &str)], left: &[(&str, &str)]) {
    let put = |files: &[(&str, &str)]| {
        for (path, text) in files {
            fs::create_dir_all(repo.join(path).parent().unwrap()).unwrap();
            fs::write(repo.join(path), text).unwrap();
        }
    };
    put(committed);
    git_in(repo, &["add", "."]);
    git_in(repo, &["commit", "-qm", "more"]);
    put(left);
}

#[test]
fn a_copy_brings_the_env_files_and_nothing_else_that_git_ignores() {
    let m = bench();
    let ignored = [
        (".env", "KEY=1"),
        ("web/.env.local", "KEY=2"),
        ("node_modules/a/.env", "KEY=3"),
        ("debug.log", "x"),
    ];
    let committed = [(".gitignore", ".env*\nnode_modules\n*.log\n"), ("web/page.ts", "")];
    fill(&m.dir.join("shop"), &committed, &ignored);
    let t = m.wait_for(&m.create("fix it").id, Status::Review);
    let copy = Path::new(&t.folder);
    assert_eq!(fs::read_to_string(copy.join(".env")).unwrap(), "KEY=1");
    assert_eq!(fs::read_to_string(copy.join("web/.env.local")).unwrap(), "KEY=2");
    assert!(!copy.join("node_modules").exists() && !copy.join("debug.log").exists());
    // Nor does it look like something the agent did.
    let changed: Vec<_> =
        Work::Copy(copy).changes(&t.base).unwrap().into_iter().map(|c| c.path).collect();
    assert_eq!(changed, ["README.md", "new.txt"]);
}

#[test]
fn an_env_file_that_the_copy_would_commit_stays_out_of_it() {
    let m = bench();
    // The person ignores it, but has not committed that yet: in the copy, git would take it.
    let left = [(".gitignore", ".env\n"), (".env", "KEY=1")];
    fill(&m.dir.join("shop"), &[("page.ts", "")], &left);
    let t = m.wait_for(&m.create("fix it").id, Status::Review);
    assert!(!Path::new(&t.folder).join(".env").exists());
}

#[test]
fn without_an_env_file_that_cannot_be_read_there_is_no_task_nor_half_a_copy() {
    let m = bench();
    let repo = m.dir.join("shop");
    fill(&repo, &[(".gitignore", ".env\n")], &[(".env", "KEY=1")]);
    let taken = unreadable(&repo.join(".env"));
    let prompt = || Prompt { text: "fix it".into(), ..Default::default() };
    let e = m.engine.create(&m.project, prompt()).unwrap_err();
    assert!(e.reason == Reason::WorktreeFailed && e.detail.starts_with(".env: "), "{e:?}");
    assert!(m.engine.db().tasks().unwrap().is_empty());
    drop(taken);
    // The name is free again: nothing of the first try was left.
    assert_eq!(m.engine.create(&m.project, prompt()).unwrap().branch, "lacrax/fix-it");
}

/// Everything the window shows of the work of a task.
fn shown(m: &Bench, id: &str) -> impl PartialEq + std::fmt::Debug + use<> {
    let shown = m.engine.work(id, |work, base| {
        let changes = work.changes(base)?;
        let mut diffs = Vec::new();
        for c in &changes {
            let lines = work.diff(base, &c.path)?;
            // The first separator is not drawn.
            diffs.push(lines.into_iter().skip_while(|l| l.sign == '@').collect::<Vec<_>>());
        }
        Ok((changes, diffs, work.files()?, work.read("new.txt")?.lines().count()))
    });
    shown.unwrap()
}

#[test]
fn a_closed_task_leaves_its_work_in_its_branch_and_takes_no_place() {
    let m = bench();
    let repo = m.dir.join("shop");
    fill(&repo, &[(".gitignore", "node_modules\n")], &[]);
    // What would stop or hang a commit of the person: a hook, a signature and no name.
    write_hook(&repo.join(".git/hooks/pre-commit"), "#!/bin/sh\nexit 1\n");
    for (key, value) in [("commit.gpgsign", "true"), ("user.name", ""), ("user.email", "")] {
        git_in(&repo, &["config", key, value]);
    }
    let t = m.wait_for(&m.create("fix it").id, Status::Review);
    // A link that goes out of the copy, as those of a package that is being developed.
    let (outside, modules) = (m.dir.join("library"), Path::new(&t.folder).join("node_modules"));
    for folder in [&outside, &modules] {
        fs::create_dir(folder).unwrap();
    }
    fs::write(outside.join("theirs.txt"), "theirs").unwrap();
    link_folder(&modules.join("library"), &outside);
    let before = shown(&m, &t.id);
    m.engine.close(&t.id, true).unwrap();
    // As if Lacrax had closed right after saving: the next one ends the job.
    let next = open_engine(&m.dir, &m.events);
    assert!(Path::new(&t.folder).exists());
    next.release_copies();
    assert!(!Path::new(&t.folder).exists());
    assert_eq!(fs::read_dir(m.dir.join("home/gone")).unwrap().count(), 0);
    assert!(outside.join("theirs.txt").exists(), "deleting the copy went through a link");
    assert_eq!(shown(&m, &t.id), before);
    assert_eq!(git_says(&repo, &["log", "--format=%s", "lacrax/fix-it"]), "fix it\nmore\nstart");
    assert_eq!(git_says(&repo, &["worktree", "list"]).lines().count(), 1);
    // The person's folder is where it was.
    assert_eq!(git_says(&repo, &["log", "--format=%s"]), "more\nstart");
    assert_eq!(git_says(&repo, &["status", "--porcelain"]), "");
}

#[test]
fn a_closed_task_goes_on_where_it_was_with_the_env_files_of_today() {
    let m = bench();
    let repo = m.dir.join("shop");
    fill(&repo, &[(".gitignore", ".env\n")], &[(".env", "KEY=1")]);
    let t = m.wait_for(&m.create("fix it").id, Status::Review);
    m.engine.close(&t.id, false).unwrap();
    m.engine.release_copies();
    assert!(!Path::new(&t.folder).exists());
    fs::write(repo.join(".env"), "KEY=2").unwrap();
    // An editor that had a file open saves it, and makes the folder again: that is no copy.
    fs::create_dir(&t.folder).unwrap();
    fs::write(Path::new(&t.folder).join("late.txt"), "late").unwrap();
    assert!(m.engine.work(&t.id, |work, _| work.read("new.txt")).is_ok());
    let go_on = || Prompt { text: "go on".into(), ..Default::default() };
    assert_eq!(m.engine.send(&t.id, go_on()).unwrap_err().reason, Reason::WorktreeFailed);
    fs::remove_dir_all(&t.folder).unwrap();
    m.engine.send(&t.id, Prompt { text: "permission echo".into(), ..Default::default() }).unwrap();
    let again = m.wait_for(&t.id, Status::Permission);
    assert_eq!((&again.folder, &again.session), (&t.folder, &t.session));
    let copy = Path::new(&t.folder);
    assert_eq!(fs::read_to_string(copy.join(".env")).unwrap(), "KEY=2");
    assert_eq!(fs::read_to_string(copy.join("new.txt")).unwrap().lines().count(), 2);
    // Working again, nobody takes its copy away.
    m.engine.release_copies();
    assert!(copy.join("new.txt").exists());
}

#[test]
fn a_copy_that_something_has_open_stays_whole_until_it_is_free() {
    let m = bench();
    let t = m.wait_for(&m.create("fix it").id, Status::Review);
    let copy = Path::new(&t.folder);
    // Where a copy moves with its files open, what stops it is the folder it is in.
    let open = in_use(&if cfg!(windows) { copy.join("new.txt") } else { copy.into() });
    m.engine.close(&t.id, true).unwrap();
    // What the person writes there meanwhile is not lost either.
    fs::write(copy.join("late.txt"), "late").unwrap();
    m.engine.release_copies();
    assert_eq!(m.engine.db().task(&t.id).unwrap().status, Status::Done);
    assert!(copy.join("README.md").exists() && copy.join(".git").exists());
    let trouble = |e: &Event| matches!(e, Event::Trouble(_));
    assert!(!m.events.lock().unwrap().iter().any(trouble), "it is nothing the person must solve");
    drop(open);
    m.engine.release_copies();
    assert!(!copy.exists());
    assert_eq!(m.engine.work(&t.id, |work, _| work.read("late.txt")).unwrap(), "late");
}

#[test]
fn a_task_whose_work_cannot_be_saved_stays_open_and_keeps_it() {
    let m = bench();
    let t = m.wait_for(&m.create("fix it").id, Status::Review);
    let file = Path::new(&t.folder).join("new.txt");
    let taken = unreadable(&file);
    let e = m.engine.close(&t.id, true).unwrap_err();
    assert!(e.reason == Reason::WorkNotSaved && e.detail.contains("new.txt"), "{e:?}");
    assert_eq!(m.engine.db().task(&t.id).unwrap().status, Status::Review);
    drop(taken);
    m.engine.release_copies();
    assert!(file.exists(), "it is still open: its copy is not to be touched");
}

#[test]
fn a_copy_that_git_could_not_give_back_is_never_deleted() {
    let m = bench();
    let (a, b) = (m.create("fix it"), m.create("fix that"));
    let (a, b) = (m.wait_for(&a.id, Status::Review), m.wait_for(&b.id, Status::Review));
    // Another repository inside, as when the agent brings a library to read it.
    let library = Path::new(&a.folder).join("library");
    fs::create_dir(&library).unwrap();
    git_in(&library, &["init", "-q"]);
    git_in(&library, &["commit", "-q", "--allow-empty", "-m", "theirs"]);
    m.engine.close(&a.id, true).unwrap();
    m.engine.release_copies();
    assert!(library.exists());
    // The person moved the project: the copy no longer belongs to anything.
    fs::rename(m.dir.join("shop"), m.dir.join("moved")).unwrap();
    m.engine.close(&b.id, true).unwrap();
    m.engine.release_copies();
    assert_eq!(m.engine.db().task(&b.id).unwrap().status, Status::Done);
    assert!(Path::new(&b.folder).join("new.txt").exists());
}

#[test]
fn without_its_branch_a_closed_task_says_so_and_no_other_takes_its_place() {
    let m = bench();
    let t = m.wait_for(&m.create("fix it").id, Status::Review);
    m.engine.close(&t.id, true).unwrap();
    m.engine.release_copies();
    // The person merged it and deleted it.
    git_in(&m.dir.join("shop"), &["branch", "-D", &t.branch]);
    let gone = Reason::BranchMissing.with(&t.branch);
    assert_eq!(m.engine.work(&t.id, |work, base| work.changes(base)).unwrap_err(), gone);
    let more = Prompt { text: "go on".into(), ..Default::default() };
    assert_eq!(m.engine.send(&t.id, more).unwrap_err(), gone);
    assert_eq!(m.engine.db().task(&t.id).unwrap().status, Status::Done);
    // With its folder, the old one would show and delete the work of the new one.
    let new = m.create("fix it");
    assert_ne!(new.folder, t.folder);
}

#[test]
fn allowing_runs_and_denying_does_not() {
    let m = bench();
    let (a, b) = (m.create("permission npm test"), m.create("permission rm all"));
    assert_ne!(a.branch, b.branch);
    let (a, b) = (m.wait_for(&a.id, Status::Permission), m.wait_for(&b.id, Status::Permission));
    assert_eq!(a.decision["code"], "npm test");
    // Nothing runs while there is no answer.
    assert!(!Path::new(&a.folder).join("executed.txt").exists());
    m.engine.answer(&a.id, &Bench::id(&a), true, None, false).unwrap();
    m.engine.answer(&b.id, &Bench::id(&b), false, Some("use something else"), false).unwrap();
    m.wait_for(&a.id, Status::Review);
    m.wait_for(&b.id, Status::Review);
    assert_eq!(fs::read_to_string(Path::new(&a.folder).join("executed.txt")).unwrap(), "npm test");
    assert!(!Path::new(&b.folder).join("executed.txt").exists());
    let action = &m.engine.conversation(&b.id).unwrap()[1];
    assert_eq!(
        (action.denied, action.result.as_str()),
        (Some(Denier::Person), "use something else")
    );
    // Answering twice does not count.
    assert!(m.engine.answer(&b.id, &Bench::id(&b), true, None, false).is_err());
}

#[test]
fn always_allow_matches_the_exact_command() {
    let m = bench();
    let a = m.create("permission npm test");
    let a = m.wait_for(&a.id, Status::Permission);
    m.engine.answer(&a.id, &Bench::id(&a), true, None, true).unwrap();
    m.wait_for(&a.id, Status::Review);
    let normalize = m.create("permission npm test");
    m.wait_for(&normalize.id, Status::Review);
    assert!(Path::new(&normalize.folder).join("executed.txt").exists());
    let other = m.create("permission npm test && rm all");
    m.wait_for(&other.id, Status::Permission);
}

#[test]
fn question_and_answer_share_the_session() {
    let m = bench();
    let t = m.create("question color");
    let t = m.wait_for(&t.id, Status::Question);
    assert_eq!(t.decision["options"][1], "Green");
    assert_eq!(m.engine.conversation(&t.id).unwrap()[1].text, "I need to know something.");
    m.engine.send(&t.id, Prompt { text: "Green".into(), ..Default::default() }).unwrap();
    m.wait_for(&t.id, Status::Review);
    let c = m.engine.conversation(&t.id).unwrap();
    assert_eq!(c.last().unwrap().text, "Got: Green");
}

#[test]
fn errors_and_crashes_end_stopped() {
    let m = bench();
    let (e, c, engine) = (m.create("error"), m.create("crash"), m.create("silent"));
    assert_eq!(m.wait_for(&e.id, Status::Stopped).decision["detail"], "Overloaded");
    assert_eq!(m.wait_for(&c.id, Status::Stopped).decision["reason"], "process_closed");
    assert_eq!(m.wait_for(&engine.id, Status::Stopped).decision["detail"], "Invalid API key");
    let chosen = Prompt { model: "haiku".into(), ..Default::default() };
    m.engine.resume(&c.id, chosen, "Go on").unwrap();
    assert_eq!(m.wait_for(&c.id, Status::Review).model, "haiku");
    assert_eq!(m.engine.conversation(&c.id).unwrap().last().unwrap().text, "Got: Go on");
}

/// What was said in a task, as it is read: who says it and what.
fn told(m: &Bench, id: &str) -> Vec<(MessageKind, String)> {
    m.engine.conversation(id).unwrap().into_iter().map(|x| (x.kind, x.text)).collect()
}

fn signed_in(m: &Bench) -> bool {
    m.engine.load_state().unwrap().accounts.remove(0).account.unwrap().signed_in
}

#[test]
fn without_a_session_it_says_so_and_nothing_of_that_stays_in_the_conversation() {
    let m = bench();
    m.engine.refresh_account(Ai::Claude).unwrap();
    let t = m.create("expired one");
    let session = t.session.clone();
    let stopped = m.wait_for(&t.id, Status::Stopped);
    assert_eq!(stopped.decision["reason"], "claude_signed_out");
    assert!(!signed_in(&m), "the sidebar asks to sign in");
    assert_eq!(told(&m, &t.id), [(MessageKind::User, "expired one".into())]);
    // Pressing again without signing in: neither it nor "go on" pile up.
    m.engine.resume(&t.id, Prompt::default(), "Go on").unwrap();
    m.wait_for(&t.id, Status::Stopped);
    fs::write(Path::new(&t.folder).join("signed-in"), "").unwrap();
    m.engine
        .resume(&t.id, Prompt { text: "and be brief".into(), ..Default::default() }, "Go on")
        .unwrap();
    let t = m.wait_for(&t.id, Status::Review);
    let asked = "expired one\n\nand be brief".to_owned();
    let answer = (MessageKind::Text, format!("Got: {asked}"));
    assert_eq!(told(&m, &t.id), [(MessageKind::User, asked), answer]);
    assert_ne!(t.session, session, "a conversation with nothing before it");
    assert!(signed_in(&m), "it worked: there is a session");
}

#[test]
fn a_message_that_failed_after_others_goes_again_as_it_was() {
    let m = bench();
    let t = m.wait_for(&m.create("fix it").id, Status::Review);
    let first = told(&m, &t.id);
    m.engine.send(&t.id, Prompt { text: "expired and more".into(), ..Default::default() }).unwrap();
    m.wait_for(&t.id, Status::Stopped);
    fs::write(Path::new(&t.folder).join("signed-in"), "").unwrap();
    m.engine.resume(&t.id, Prompt::default(), "Go on").unwrap();
    let after = m.wait_for(&t.id, Status::Review);
    assert_eq!(after.session, t.session, "what was said before is still there");
    let new = [
        (MessageKind::User, "expired and more".into()),
        (MessageKind::Text, "Got: expired and more".into()),
    ];
    assert_eq!(told(&m, &t.id), [first, new.into()].concat());
}

#[test]
fn signing_in_sends_again_what_was_left_waiting_and_only_that() {
    let m = bench();
    m.engine.refresh_account(Ai::Claude).unwrap();
    let (waits, other) = (m.create("expired one"), m.create("error"));
    let waits = m.wait_for(&waits.id, Status::Stopped);
    m.wait_for(&other.id, Status::Stopped);
    // It still says whose account it is: that proves nothing.
    let expired = m.dir.join("home/expired");
    fs::write(&expired, "").unwrap();
    m.engine.refresh_account(Ai::Claude).unwrap();
    assert!(!signed_in(&m));
    assert_eq!(m.engine.db().task(&waits.id).unwrap().status, Status::Stopped);
    fs::remove_file(&expired).unwrap();
    fs::write(Path::new(&waits.folder).join("signed-in"), "").unwrap();
    m.engine.refresh_account(Ai::Claude).unwrap();
    assert!(signed_in(&m));
    m.wait_for(&waits.id, Status::Review);
    assert_eq!(told(&m, &waits.id).len(), 2);
    assert_eq!(m.engine.db().task(&other.id).unwrap().status, Status::Stopped);
    // Once: what is opened later finds nothing left to send.
    m.engine.refresh_account(Ai::Claude).unwrap();
    assert_eq!(m.engine.db().task(&waits.id).unwrap().status, Status::Review);
}

#[test]
fn a_message_changes_its_turn_whole_or_not_at_all() {
    let m = bench();
    let (t, other) = (m.create("expired one"), m.create("expired two"));
    m.wait_for(&t.id, Status::Stopped);
    m.wait_for(&other.id, Status::Stopped);
    let db = m.engine.db();
    let ids = |task: &str| db.turns(task).unwrap().into_iter().map(|t| t.id).collect::<Vec<_>>();
    let before = ids(&t.id);
    // It cannot go in: that turn is already of another task.
    let taken = db.turns(&other.id).unwrap().remove(0);
    assert!(db.replace_turn(&t.id, &before[0], &taken, "another").is_err());
    assert_eq!(ids(&t.id), before, "what was asked for is still there");
    assert_eq!(db.task(&t.id).unwrap().session, t.session);
}

#[test]
fn one_that_was_halfway_does_not_keep_the_others_from_being_sent_again() {
    let m = bench();
    m.engine.refresh_account(Ai::Claude).unwrap();
    let all = ["expires one", "expired one", "expires two"].map(|text| m.create(text));
    let [half, waits, _] = all.map(|t| m.wait_for(&t.id, Status::Stopped));
    fs::write(Path::new(&waits.folder).join("signed-in"), "").unwrap();
    m.engine.refresh_account(Ai::Claude).unwrap();
    m.wait_for(&waits.id, Status::Review);
    // What to do with it is up to the person: its AI did read it.
    assert_eq!(m.engine.db().task(&half.id).unwrap().status, Status::Stopped);
    assert_eq!(told(&m, &half.id).len(), 2);
}

#[test]
fn a_chat_needs_no_project_and_waits_for_nobody() {
    let m = bench();
    let ask = |text: &str| Prompt { text: text.into(), ..Default::default() };
    let t = m.engine.create("", ask("tell me")).unwrap();
    let t = m.wait_for(&t.id, Status::Idle);
    assert_eq!((t.project.as_str(), t.branch.as_str(), t.files), ("", "", 0));
    // A folder of its own, out of any repository, and the project of the person as it was.
    let folder = Path::new(&t.folder);
    let chats = lacrax_lib::common::make_home(m.dir.join("home")).join("chats");
    assert!(folder.starts_with(chats) && folder.join("new.txt").exists());
    assert!(!folder.join(".git").exists());
    assert_eq!(git_says(&m.dir.join("shop"), &["branch", "--list", "lacrax/*"]), "");
    let rules = |m: &Bench| {
        let turn = m.engine.db().turns(&t.id).unwrap().pop().unwrap().id;
        fs::read_to_string(m.dir.join("home/runs").join(turn).join("rules.md")).unwrap()
    };
    assert!(rules(&m).contains("conversation with a person") && !rules(&m).contains("worktree"));
    // Nobody sees a project that is not one, and a chat says nothing of how well a model works.
    assert_eq!(m.engine.load_state().unwrap().projects.len(), 1);
    assert!(m.engine.db().model_records().unwrap().is_empty());
    m.engine.release_copies();
    m.engine.send(&t.id, ask("and more")).unwrap();
    let again = m.wait_for(&t.id, Status::Idle);
    assert_eq!((again.session, told(&m, &t.id).len()), (t.session.clone(), 4));
    // What it cannot do on its own does wait, and what is always allowed stays in the chats.
    m.engine.send(&t.id, ask("permission npm test")).unwrap();
    let t = m.wait_for(&t.id, Status::Permission);
    m.engine.answer(&t.id, t.decision["id"].as_str().unwrap(), true, None, true).unwrap();
    m.wait_for(&t.id, Status::Idle);
    let of_project = m.create("permission npm test");
    m.wait_for(&of_project.id, Status::Permission);
}

#[test]
fn a_chat_whose_folder_is_gone_goes_on() {
    let m = bench();
    let t = m.engine.create("", Prompt { text: "tell me".into(), ..Default::default() }).unwrap();
    let t = m.wait_for(&t.id, Status::Idle);
    fs::remove_dir_all(&t.folder).unwrap();
    m.engine.send(&t.id, Prompt { text: "and more".into(), ..Default::default() }).unwrap();
    m.wait_for(&t.id, Status::Idle);
}

#[test]
fn deleting_leaves_nothing_of_a_conversation_and_never_touches_a_branch() {
    let m = bench();
    let ask = |text: &str| Prompt { text: text.into(), ..Default::default() };
    let chat = m.engine.create("", ask("slow one")).unwrap();
    m.wait_for(&chat.id, Status::Running);
    assert_eq!(m.engine.delete(&chat.id).unwrap_err().reason, Reason::TaskOpen);
    m.engine.stop(&chat.id).unwrap();
    let done = m.wait_for(&m.create("fix it").id, Status::Review);
    // Its work is not in its branch yet.
    assert_eq!(m.engine.delete(&done.id).unwrap_err().reason, Reason::TaskOpen);
    m.engine.close(&done.id, true).unwrap();
    let runs = || fs::read_dir(m.dir.join("home/runs")).unwrap().count();
    assert_eq!(runs(), 2);
    for t in [&chat, &done] {
        m.engine.delete(&t.id).unwrap();
        assert_eq!(m.engine.db().task(&t.id).unwrap_err().reason, Reason::TaskMissing);
        assert!(!Path::new(&t.folder).exists(), "{}", t.folder);
    }
    assert_eq!(runs(), 0);
    let work = git_says(&m.dir.join("shop"), &["show", &format!("{}:new.txt", done.branch)]);
    assert_eq!(work, "one\ntwo");
}

#[test]
fn its_ai_names_a_conversation_once_there_is_a_subject_and_the_person_has_the_last_word() {
    let m = bench();
    let ask = |text: &str| Prompt { text: text.into(), ..Default::default() };
    let title = |id: &str| {
        let t = m.engine.db().task(id).unwrap();
        (t.title, t.is_named)
    };
    let t = m.engine.create("", ask("hello")).unwrap();
    m.engine.name(&t.id);
    assert_eq!(title(&t.id), ("hello".into(), false));
    m.wait_for(&t.id, Status::Idle);
    m.engine.send(&t.id, ask("fix the cart")).unwrap();
    m.engine.name(&t.id);
    assert_eq!(title(&t.id), ("About hello fix the cart".into(), true));
    // The one of the person stays, also if that of its AI comes later.
    m.engine.rename(&t.id, "  My cart\nof today ").unwrap();
    m.engine.name(&t.id);
    assert_eq!(title(&t.id), ("My cart of today".into(), true));
    m.engine.rename(&t.id, "   ").unwrap();
    assert_eq!(title(&t.id).0, "My cart of today");
    // Without an answer, what was asked for is its name.
    fs::write(m.dir.join("home/offline"), "").unwrap();
    let t = m.create("fix it");
    m.engine.name(&t.id);
    assert_eq!(title(&t.id), ("fix it".into(), true));
    let codex = Prompt { ai: Ai::Codex, ..ask("the cart adds up wrong") };
    let t = m.engine.create("", codex).unwrap();
    m.engine.name(&t.id);
    assert_eq!(title(&t.id), ("About the cart".into(), true));
}

#[test]
fn a_project_that_goes_leaves_all_in_its_place_and_comes_back_asking_again() {
    let m = bench();
    let repo = m.dir.join("shop");
    let ask = |text: &str| Prompt { text: text.into(), ..Default::default() };
    let chat = m.engine.create("", ask("hello")).unwrap();
    m.wait_for(&chat.id, Status::Idle);
    let t = m.create("permission npm test");
    let t = m.wait_for(&t.id, Status::Permission);
    m.engine.answer(&t.id, &Bench::id(&t), true, None, true).unwrap();
    m.wait_for(&t.id, Status::Review);
    m.engine.save_task(&m.project, &ask("Write the news")).unwrap();
    m.engine.rename_project(&m.project, " My\nshop ").unwrap();
    m.engine.rename_project(&m.project, "  ").unwrap();
    // Its work is not in its branch yet.
    assert_eq!(m.engine.remove_project(&m.project).unwrap_err().reason, Reason::ProjectInUse);
    assert_eq!(m.engine.load_state().unwrap().allowed.len(), 1);
    m.engine.close(&t.id, true).unwrap();
    m.engine.remove_project(&m.project).unwrap();
    let s = m.engine.load_state().unwrap();
    assert_eq!((s.projects.len(), s.saved.len(), s.allowed.len()), (0, 0, 0));
    let [only] = &s.tasks[..] else { panic!("{:?}", s.tasks) };
    assert_eq!(only.id, chat.id, "a chat is of no project");
    // Nothing of it works where nobody would see it.
    for gone in [
        m.engine.create(&m.project, ask("fix it")).map(drop),
        m.engine.send(&t.id, ask("and more")),
        m.engine.remove_project(&m.project),
        m.engine.rename_project(&m.project, "Shop"),
        m.engine.remove_project(""),
    ] {
        assert_eq!(gone.unwrap_err().reason, Reason::ProjectMissing);
    }
    // Its copy was still there, and goes as any other. Its folder and its branches are untouched.
    m.engine.release_copies();
    assert!(!Path::new(&t.folder).exists() && repo.join("README.md").exists());
    assert!(!git_says(&repo, &["branch", "--list", &t.branch]).is_empty());
    let back = m.engine.add_project(&repo).unwrap();
    assert_eq!((&back.id, back.name.as_str()), (&m.project, "My shop"));
    let s = m.engine.load_state().unwrap();
    assert_eq!((s.projects.len(), s.tasks.len(), s.saved.len()), (1, 2, 1));
    let again = m.create("permission npm test");
    m.wait_for(&again.id, Status::Permission);
}

#[test]
fn a_project_never_goes_with_a_task_that_is_just_beginning() {
    let m = bench();
    for wait in [0, 60, 120, 180, 240] {
        let (task, gone) = std::thread::scope(|s| {
            let task = s.spawn(|| {
                m.engine.create(&m.project, Prompt { text: "fix it".into(), ..Default::default() })
            });
            sleep(Duration::from_millis(wait));
            let gone = m.engine.remove_project(&m.project);
            (task.join().unwrap(), gone)
        });
        assert!(task.is_ok() != gone.is_ok(), "after {wait} ms: {task:?}, {gone:?}");
        if let Ok(t) = task {
            m.wait_for(&t.id, Status::Review);
            m.engine.close(&t.id, true).unwrap();
        }
        m.engine.add_project(&m.dir.join("shop")).unwrap();
    }
}

#[test]
fn what_never_got_to_start_keeps_its_instruction() {
    let m = bench();
    let t = m.create("silent one");
    let said = |text: &str| {
        m.wait_for(&t.id, Status::Stopped);
        m.engine.resume(&t.id, Prompt { text: text.into(), ..Default::default() }, "Go on")?;
        m.engine.db().turns(&t.id).map(|all| all.last().unwrap().instruction.clone())
    };
    assert_eq!(said("").unwrap(), "silent one");
    assert_eq!(said("and be brief").unwrap(), "silent one\n\nand be brief");
    assert_eq!(said("in English").unwrap(), "silent one\n\nand be brief\n\nin English");
}

#[test]
fn every_task_starts_as_soon_as_it_is_asked_for() {
    let m = bench();
    let all: Vec<_> = (0..6).map(|_| m.create("slow").id).collect();
    let status = |id: &String| m.engine.db().task(id).unwrap().status;
    assert_eq!(all.iter().map(status).collect::<Vec<_>>(), vec![Status::Running; 6]);
}

#[test]
fn what_an_agent_writes_is_seen_live_and_stays_if_it_is_stopped() {
    let m = bench();
    let a = m.create("slow");
    let t0 = Instant::now();
    while m.engine.conversation(&a.id).unwrap().len() < 2 {
        assert!(t0.elapsed() < Duration::from_secs(10));
        sleep(Duration::from_millis(50));
    }
    let live = m.engine.conversation(&a.id).unwrap().pop().unwrap();
    assert!(live.live && live.text == "Half wa");
    m.engine.stop(&a.id).unwrap();
    assert_eq!(m.engine.db().task(&a.id).unwrap().status, Status::Stopped);
    let rest_message = m.engine.conversation(&a.id).unwrap().pop().unwrap();
    assert!(!rest_message.live && rest_message.text == "Half wa");
}

#[test]
fn catches_up_when_reopened() {
    let m = bench();
    let t = m.create("permission npm run build");
    m.wait_for(&t.id, Status::Permission);
    // A second instance, as if Lacrax had been closed and opened.
    let second = open_engine(&m.dir, &m.events);
    let t = second.db().task(&t.id).unwrap();
    assert_eq!(t.status, Status::Permission);
    second.answer(&t.id, &Bench::id(&t), true, None, false).unwrap();
    m.wait_for(&t.id, Status::Review);
    let notices =
        m.events.lock().unwrap().iter().filter(|e| matches!(e, Event::Notice { .. })).count();
    assert_eq!(notices, 2, "one for the permission and one at the end");
}

#[test]
fn an_update_leaves_the_working_agents_their_permissions() {
    let m = bench();
    let t = m.create("later npm test");
    // What opens after an update is another program, with its own date.
    let updated = m.dir.join("updated.exe");
    fs::copy(env!("CARGO_BIN_EXE_lacrax"), &updated).unwrap();
    let file = fs::File::options().write(true).open(&updated).unwrap();
    file.set_modified(SystemTime::now()).unwrap();
    drop(file);
    let second = Engine::new(m.dir.join("home"), updated, |_| {}).unwrap();
    fs::write(Path::new(&t.folder).join("go"), "").unwrap();
    let t = m.wait_for(&t.id, Status::Permission);
    second.answer(&t.id, &Bench::id(&t), true, None, false).unwrap();
    m.wait_for(&t.id, Status::Review);
    assert_eq!(fs::read_to_string(Path::new(&t.folder).join("executed.txt")).unwrap(), "npm test");
}

#[test]
fn a_working_task_says_what_it_is_on_and_an_ended_one_nothing() {
    let m = bench();
    let t = m.create("busy");
    let doing = || {
        let tasks = m.engine.load_state().unwrap().tasks;
        tasks[0].doing.clone().map(|d| (d.verb, d.text))
    };
    let t0 = Instant::now();
    while doing().is_none() {
        assert!(t0.elapsed() < Duration::from_secs(20));
        m.events.lock().unwrap().clear();
        m.engine.tick();
        sleep(Duration::from_millis(50));
    }
    assert_eq!(doing(), Some((Verb::Edit, "src/cart.rs".to_owned())));
    assert!(m.events.lock().unwrap().contains(&Event::Tasks), "the window was not told");
    m.events.lock().unwrap().clear();
    m.engine.tick();
    assert!(m.events.lock().unwrap().is_empty(), "nothing new, nothing to tell");
    m.engine.stop(&t.id).unwrap();
    assert_eq!(doing(), None);
}

/// How many of eight at the same time were accepted.
fn at_once(f: impl Fn() -> bool + Sync) -> usize {
    let start = Barrier::new(8);
    std::thread::scope(|s| {
        let all: Vec<_> = (0..8)
            .map(|_| {
                s.spawn(|| {
                    start.wait();
                    f()
                })
            })
            .collect();
        all.into_iter().map(|h| h.join().unwrap()).filter(|ok| *ok).count()
    })
}

#[test]
fn a_request_is_answered_once_and_a_message_is_sent_once() {
    let m = bench();
    let t = m.create("permission npm test");
    let t = m.wait_for(&t.id, Status::Permission);
    let id = Bench::id(&t);
    assert_eq!(at_once(|| m.engine.answer(&t.id, &id, true, None, false).is_ok()), 1);
    m.wait_for(&t.id, Status::Review);
    let more = || Prompt { text: "one more thing".into(), ..Default::default() };
    assert_eq!(at_once(|| m.engine.send(&t.id, more()).is_ok()), 1);
    m.wait_for(&t.id, Status::Review);
    assert_eq!(m.engine.db().turns(&t.id).unwrap().len(), 2);
}

#[test]
fn quitting_stops_every_agent_and_lets_none_begin() {
    let m = bench();
    let asks = m.wait_for(&m.create("permission npm test").id, Status::Permission);
    let slow = m.wait_for(&m.create("slow").id, Status::Running);
    assert_eq!(m.engine.active(), 2);
    m.events.lock().unwrap().clear();
    m.engine.stop_all();
    // Asked for at the very last moment.
    let waits = m.create("anything else");
    m.engine.tick();
    let status = |engine: &Engine, id: &str| engine.db().task(id).unwrap().status;
    for t in [&asks, &slow] {
        let turn = m.engine.db().turns(&t.id).unwrap().pop().unwrap();
        assert!(!lacrax_lib::ai::is_alive(turn.pid, turn.started_at), "{}", t.title);
        assert_eq!(status(&m.engine, &t.id), Status::Stopped);
    }
    assert_eq!(status(&m.engine, &waits.id), Status::Queued);
    assert_eq!(m.engine.active(), 0);
    let told = m.events.lock().unwrap().iter().any(|e| matches!(e, Event::Notice(_)));
    assert!(!told, "whoever quits does not want to be told");

    // The next time: what waited starts on its own, and what was stopped goes on when asked.
    let again = open_engine(&m.dir, &m.events);
    let until = |id: &str, wanted: Status| {
        let t0 = Instant::now();
        while status(&again, id) != wanted {
            assert!(t0.elapsed() < Duration::from_secs(20), "{:?}", status(&again, id));
            again.tick();
            sleep(Duration::from_millis(50));
        }
    };
    until(&waits.id, Status::Review);
    assert_eq!(status(&again, &asks.id), Status::Stopped);
    again.resume(&asks.id, Prompt::default(), "permission npm test").unwrap();
    until(&asks.id, Status::Permission);
}

#[test]
fn quitting_right_after_an_agent_ends_keeps_what_it_did() {
    let m = bench();
    let t = m.create("anything");
    let turn = m.engine.db().turns(&t.id).unwrap().remove(0);
    let t0 = Instant::now();
    while lacrax_lib::ai::is_alive(turn.pid, turn.started_at) {
        assert!(t0.elapsed() < Duration::from_secs(20));
        sleep(Duration::from_millis(20));
    }
    m.engine.stop_all();
    assert_eq!(m.engine.db().task(&t.id).unwrap().status, Status::Review);
}

#[test]
fn stopping_a_task_that_just_ended_keeps_its_ending() {
    let m = bench();
    let t = m.create("anything");
    let turn = m.engine.db().turns(&t.id).unwrap().remove(0);
    let t0 = Instant::now();
    while lacrax_lib::ai::is_alive(turn.pid, turn.started_at) {
        assert!(t0.elapsed() < Duration::from_secs(20));
        sleep(Duration::from_millis(20));
    }
    // Slow right after reading the ending, and before writing it down.
    let (reading, heard) = mpsc::channel();
    let slow = Engine::new(m.dir.join("home"), "no-program".into(), move |e| {
        if matches!(e, Event::Conversation(_)) && reading.send(()).is_ok() {
            sleep(Duration::from_millis(300));
        }
    })
    .unwrap();
    std::thread::scope(|s| {
        s.spawn(|| slow.tick());
        heard.recv().unwrap();
        slow.stop(&t.id).unwrap();
    });
    assert_eq!(m.engine.db().task(&t.id).unwrap().status, Status::Review);
}

#[test]
fn a_failure_with_one_task_stops_neither_the_rest_nor_the_watcher() {
    let m = bench();
    let (bad, good) = (m.create("anything"), m.create("something"));
    let id = bad.id.clone();
    let watcher = Engine::new(m.dir.join("home"), "no-program".into(), move |e| {
        assert!(e != Event::Conversation(id.clone()), "this task breaks it");
    })
    .unwrap();
    let t0 = Instant::now();
    while watcher.db().task(&good.id).unwrap().status != Status::Review {
        assert!(t0.elapsed() < Duration::from_secs(20));
        watcher.tick();
        sleep(Duration::from_millis(50));
    }
    let log = fs::read_to_string(m.dir.join("home/logs/lacrax.log")).unwrap();
    assert!(log.contains(&bad.id) && log.contains("this task breaks it"), "{log}");
}

#[test]
fn counts_the_changes_while_it_waits_for_a_permission() {
    let m = bench();
    let t = m.create("draft npm test");
    let t = m.wait_for(&t.id, Status::Permission);
    assert_eq!((t.added, t.removed), (2, 0));
}

#[test]
fn many_at_once() {
    let m = bench();
    let finished = std::sync::atomic::AtomicBool::new(false);
    let created: Vec<Task> = std::thread::scope(|s| {
        s.spawn(|| {
            while !finished.load(std::sync::atomic::Ordering::Relaxed) {
                m.engine.tick()
            }
        });
        let threads: Vec<_> = (0..8).map(|_| s.spawn(|| m.create("same name"))).collect();
        let v = threads.into_iter().map(|h| h.join().unwrap()).collect();
        finished.store(true, std::sync::atomic::Ordering::Relaxed);
        v
    });
    let branches: std::collections::HashSet<_> = created.iter().map(|t| &t.branch).collect();
    assert_eq!(branches.len(), 8);
    for t in &created {
        m.wait_for(&t.id, Status::Review);
        assert_eq!(m.engine.db().turns(&t.id).unwrap().len(), 1);
    }
}

#[test]
fn hostile_input_is_refused() {
    let m = bench();
    let img = |mime: &str| Prompt {
        text: "look".into(),
        images: vec![ImageAttachment { mime: mime.into(), data: "aG9sYQ==".into() }],
        ..Default::default()
    };
    assert!(m.engine.create(&m.project, img("image/svg+xml")).is_err());
    let t = m.engine.create(&m.project, img("image/png")).unwrap();
    let t = m.wait_for(&t.id, Status::Review);
    assert!(m.engine.conversation(&t.id).unwrap()[1].text.contains("1.png"));
    assert!(Work::Copy(Path::new(&t.folder)).read("../../../lacrax.db").is_err());
    assert!(m.engine.add_project(&std::env::temp_dir()).is_err());
    assert!(
        m.engine
            .create(
                &m.project,
                Prompt {
                    text: "x".into(),
                    permissions: "bypassPermissions".into(),
                    ..Default::default()
                }
            )
            .is_err()
    );
}

#[test]
fn asking_claude_writes_nothing() {
    let fake = Path::new(env!("CARGO_BIN_EXE_fake-claude"));
    let before = fs::read_dir(".").unwrap().count();
    assert_eq!(lacrax_lib::claude::version(fake).unwrap(), "0.0.0");
    assert_eq!(fs::read_dir(".").unwrap().count(), before);
}

#[test]
fn the_work_of_a_closed_task_goes_to_the_folder_of_the_person_only_when_they_say() {
    let m = bench();
    let repo = m.dir.join("shop");
    let into = git_says(&repo, &["symbolic-ref", "--short", "HEAD"]);
    let t = m.wait_for(&m.create("fix it").id, Status::Review);
    assert_eq!(t.started_from, into);
    // Its last work is only in the copy, and would be left behind.
    assert_eq!(m.engine.merge(&t.id, &into).unwrap_err().reason, Reason::TaskOpen);
    m.engine.close(&t.id, true).unwrap();
    let check = m.engine.check_merge(&t.id).unwrap();
    assert_eq!((check.fit, check.into.as_str()), (Fit::Ready, into.as_str()));
    assert_eq!(git_says(&repo, &["status", "--porcelain"]), "", "looking touched the folder");

    m.engine.merge(&t.id, &into).unwrap();
    assert_eq!(git_says(&repo, &["status", "--porcelain"]), "M  README.md\nA  new.txt");
    let merged = |m: &Bench| m.engine.db().task(&t.id).unwrap().merged_into;
    assert_eq!(merged(&m), into);
    // The person thinks better of it.
    git_in(&repo, &["reset", "-q", "--hard"]);
    assert_eq!(m.engine.check_merge(&t.id).unwrap().fit, Fit::Ready);
    assert_eq!(merged(&m), "");
    // Merged by the person, on their own.
    git_in(&repo, &["merge", "-q", "--squash", &t.branch]);
    git_in(&repo, &["commit", "-qm", "mine"]);
    assert_eq!(m.engine.check_merge(&t.id).unwrap().fit, Fit::Merged);
    assert_eq!(merged(&m), into);
    // Working again, what it does now is not there.
    m.engine.send(&t.id, Prompt { text: "go on".into(), ..Default::default() }).unwrap();
    assert_eq!(merged(&m), "");
    m.wait_for(&t.id, Status::Review);
}

#[test]
fn discarding_takes_the_copy_and_the_branch_and_leaves_what_was_said() {
    let m = bench();
    let repo = m.dir.join("shop");
    let why = |r: Res<()>| r.err().map(|e| e.reason);
    let t = m.create("slow");
    m.engine.tick();
    assert_eq!(why(m.engine.discard(&t.id)), Some(Reason::TaskOpen), "its agent works");
    m.engine.stop(&t.id).unwrap();

    let t = m.wait_for(&m.create("fix it").id, Status::Review);
    m.engine.discard(&t.id).unwrap();
    // As if Lacrax had closed right there: the next one takes the copy away.
    let next = open_engine(&m.dir, &m.events);
    next.release_copies();
    assert!(!Path::new(&t.folder).exists());
    assert_eq!(git_says(&repo, &["branch", "--list", &t.branch]), "");
    assert_eq!(git_says(&repo, &["status", "--porcelain"]), "");
    let after = next.db().task(&t.id).unwrap();
    assert!(after.discarded && after.status == Status::Cancelled && after.added == 0);
    assert_eq!(next.conversation(&t.id).unwrap()[0].text, "fix it");
    let more = Prompt { text: "go on".into(), ..Default::default() };
    assert_eq!(why(next.send(&t.id, more)), Some(Reason::WorkDiscarded));
    assert_eq!(why(next.work(&t.id, |w, _| w.files().map(drop))), Some(Reason::WorkDiscarded));

    // With its copy gone long ago, and with its branch open in the folder of the person.
    let t = m.wait_for(&m.create("another").id, Status::Review);
    m.engine.close(&t.id, true).unwrap();
    m.engine.release_copies();
    git_in(&repo, &["switch", "-q", &t.branch]);
    assert_eq!(why(m.engine.discard(&t.id)), Some(Reason::BranchInUse));
    assert!(!m.engine.db().task(&t.id).unwrap().discarded);
    git_in(&repo, &["switch", "-q", "-"]);
    m.engine.discard(&t.id).unwrap();
    assert_eq!(git_says(&repo, &["branch", "--list", &t.branch]), "");
}

#[test]
fn an_action_that_never_ended_is_not_told_as_done() {
    let m = bench();
    let t = m.wait_for(&m.create("permission rm all").id, Status::Permission);
    let action = || m.engine.conversation(&t.id).unwrap().pop().unwrap();
    assert!(action().live && !action().unfinished);
    m.engine.stop(&t.id).unwrap();
    assert!(!action().live && action().unfinished);
    let t = m.wait_for(&m.create("permission ls").id, Status::Permission);
    m.engine.answer(&t.id, &Bench::id(&t), true, None, false).unwrap();
    m.wait_for(&t.id, Status::Review);
    let all = m.engine.conversation(&t.id).unwrap();
    assert!(all.iter().all(|x| !x.live && !x.unfinished));
}

#[test]
fn what_never_got_to_start_keeps_its_images() {
    let m = bench();
    let image = |data: &str| ImageAttachment { mime: "image/png".into(), data: data.into() };
    let with = |text: &str, images| Prompt { text: text.into(), images, ..Default::default() };
    let first = with("silent one", vec![image("b25l"), image("dHdv")]);
    let t = m.engine.create(&m.project, first).unwrap();
    m.wait_for(&t.id, Status::Stopped);
    m.engine.resume(&t.id, with("", vec![image("dGhyZWU=")]), "Go on").unwrap();
    let turn = m.engine.db().turns(&t.id).unwrap().pop().unwrap();
    assert_eq!(turn.images, 3);
    let kept = m.dir.join("home/runs").join(turn.id).join("attachments");
    let read = |n: u32| fs::read_to_string(kept.join(format!("{n}.png"))).unwrap();
    assert_eq!([read(1), read(2), read(3)], ["one", "two", "three"]);
}

#[test]
fn what_is_attached_is_read_from_the_first_message_to_the_last() {
    let m = bench();
    let (own, brand) = (m.dir.join("own"), m.dir.join("brand"));
    fs::create_dir_all(&own).unwrap();
    fs::create_dir_all(&brand).unwrap();
    fs::write(own.join("invoice.txt"), "as it was").unwrap();
    let looked = |paths: &[&Path]| {
        look_at(&paths.iter().map(|p| p.to_path_buf()).collect::<Vec<_>>()).unwrap().attached
    };
    let with = |text: &str, paths: &[&Path]| Prompt {
        text: text.into(),
        attached: looked(paths),
        ..Default::default()
    };
    // Its agent never opens: what it was given goes again with the next message.
    let first = with("silent one", &[&own.join("invoice.txt"), &brand]);
    let t = m.engine.create(&m.project, first).unwrap();
    m.wait_for(&t.id, Status::Stopped);
    fs::write(own.join("invoice.txt"), "changed later").unwrap();
    let more = with("", &[&own.join("invoice.txt")]);
    m.engine.resume(&t.id, more, "Go on").unwrap();
    m.wait_for(&t.id, Status::Stopped);
    let turn = m.engine.db().turns(&t.id).unwrap().pop().unwrap();
    let names: Vec<_> = turn.attached.iter().map(|x| x.name.as_str()).collect();
    assert_eq!(names, ["invoice.txt", "brand", "invoice-2.txt"]);
    let files = m.dir.join("home/runs").join(&turn.id).join("files");
    let read = |name: &str| fs::read_to_string(files.join(name)).unwrap();
    assert_eq!([read("invoice.txt"), read("invoice-2.txt")], ["as it was", "changed later"]);
    let shown = &m.engine.conversation(&t.id).unwrap()[0];
    assert_eq!((shown.attached.len(), shown.text.contains("Attached")), (3, false));
    // Two more messages, with nothing: it can still go back to all of it, and only to read.
    let first = with("anything", &[&own.join("invoice.txt"), &brand]);
    let t = m.engine.create(&m.project, first).unwrap();
    m.wait_for(&t.id, Status::Review);
    let turn = m.engine.db().turns(&t.id).unwrap().pop().unwrap();
    m.engine.send(&t.id, with("given", &[])).unwrap();
    m.wait_for(&t.id, Status::Review);
    let said = m.engine.conversation(&t.id).unwrap().pop().unwrap().text;
    let rules: Value = serde_json::from_str(&said).unwrap();
    let place = m.dir.file_name().unwrap().to_string_lossy();
    for folder in [format!("home/runs/{}/files", turn.id), "brand".into()] {
        let end = format!("{place}/{folder}/**)");
        for (what, tool) in [("allow", "Read("), ("ask", "Edit(")] {
            let all = rules[what].as_array().unwrap().iter().filter_map(|r| r.as_str());
            let is_there = |r: &str| r.starts_with(tool) && r.ends_with(&end);
            assert!(all.clone().any(is_there), "{what} {end}: {rules}");
            assert!(all.clone().all(|r| r.starts_with(tool)), "{rules}");
        }
    }
    let gone = Prompt { attached: looked(&[&brand]), ..with("anything", &[]) };
    fs::remove_dir(&brand).unwrap();
    assert_eq!(m.engine.send(&t.id, gone).unwrap_err().reason, Reason::FileUnreadable);
}

#[test]
fn a_correction_after_merging_is_no_clash_and_discarding_counts_all_that_is_there() {
    let m = bench();
    let repo = m.dir.join("shop");
    let into = git_says(&repo, &["symbolic-ref", "--short", "HEAD"]);
    let t = m.wait_for(&m.create("fix it").id, Status::Review);
    // The person goes on in the copy, with something that is not text too.
    fs::write(Path::new(&t.folder).join("mine.txt"), "1\n2\n3\n").unwrap();
    fs::write(Path::new(&t.folder).join("logo.png"), b"\x89PNG\0\0").unwrap();
    let loss = m.engine.loss(&t.id).unwrap();
    assert_eq!((loss.files, loss.added), (4, t.added + 3));
    assert_eq!(loss.kept_in, "");
    m.engine.close(&t.id, true).unwrap();
    m.engine.merge(&t.id, &into).unwrap();
    assert_eq!(m.engine.loss(&t.id).unwrap().kept_in, into);
    fs::write(repo.join("new.txt"), "corrected\n").unwrap();
    git_in(&repo, &["commit", "-qam", "mine"]);
    assert_eq!(m.engine.check_merge(&t.id).unwrap().fit, Fit::Merged);
    // It is no longer all there, so nobody promises it.
    assert_eq!(m.engine.loss(&t.id).unwrap().kept_in, "");
}

/// The GitHub of the person: what GitHub CLI answers, and a folder that gets what is uploaded.
struct OnGithub(Bench);

impl OnGithub {
    fn new() -> Self {
        let g = Self(bench());
        let mut settings = g.0.engine.db().settings();
        settings.gh = settings.claude.clone();
        g.0.engine.db().set_data(Key::Settings, &settings).unwrap();
        fs::create_dir(g.remote()).unwrap();
        git_in(&g.remote(), &["init", "-q", "--bare"]);
        let instead = format!("url.{}.pushInsteadOf", g.remote().display());
        git_in(&g.repo(), &["config", &instead, "https://github.com/ana/shop.git"]);
        git_in(&g.repo(), &["remote", "add", "origin", "https://github.com/ana/shop.git"]);
        g.is(json!({"login": "ana", "permission": "WRITE", "visibility": "PRIVATE",
            "branches": [g.base()]}));
        g
    }
    fn repo(&self) -> PathBuf {
        self.0.dir.join("shop")
    }
    fn remote(&self) -> PathBuf {
        self.0.dir.join("github")
    }
    fn base(&self) -> String {
        git_says(&self.repo(), &["symbolic-ref", "--short", "HEAD"])
    }
    fn is(&self, state: Value) {
        fs::write(self.0.dir.join("home/gh.json"), state.to_string()).unwrap();
    }
    fn change(&self, key: &str, value: Value) {
        let mut state = self.state();
        state[key] = value;
        self.is(state);
    }
    fn state(&self) -> Value {
        let text = fs::read_to_string(self.0.dir.join("home/gh.json")).unwrap();
        serde_json::from_str(&text).unwrap()
    }
    fn uploaded(&self) -> String {
        git_says(&self.remote(), &["for-each-ref", "--format=%(refname:short) %(objectname)"])
    }
    fn tip(&self, t: &Task) -> String {
        git_says(&self.repo(), &["rev-parse", &t.branch])
    }
    /// A task whose agent has ended, and that the person has closed.
    fn closed(&self, text: &str) -> Task {
        let t = self.0.wait_for(&self.0.create(text).id, Status::Review);
        self.0.engine.close(&t.id, true).unwrap();
        self.0.engine.db().task(&t.id).unwrap()
    }
    fn seen(&self, t: &Task) -> PullTarget {
        self.0.engine.check_pull(&t.id).unwrap().target
    }
    fn publish(&self, t: &Task, seen: &PullTarget) -> Res<()> {
        self.0.engine.publish(&t.id, seen, "A title", "A text")
    }
    fn task(&self, t: &Task) -> Task {
        self.0.engine.db().task(&t.id).unwrap()
    }
}

#[test]
fn a_pull_request_takes_only_its_branch_to_github_and_only_when_the_person_says() {
    let g = OnGithub::new();
    let engine = &g.0.engine;
    let t = g.0.wait_for(&g.0.create("fix it").id, Status::Review);
    // Its last work is only in the copy, and would be left behind.
    assert_eq!(engine.check_pull(&t.id).unwrap_err().reason, Reason::TaskOpen);
    engine.close(&t.id, true).unwrap();
    let offer = engine.pull_offer(&t.id).unwrap();
    assert_eq!((offer.repo.as_str(), offer.is_behind), ("ana/shop", false));

    let check = engine.check_pull(&t.id).unwrap();
    let there = PullTarget {
        login: "ana".into(),
        repo: "ana/shop".into(),
        is_public: false,
        base: g.base(),
        url: String::new(),
    };
    assert_eq!(check.target, there);
    // The first commit of the person was never uploaded either.
    assert_eq!((check.text.as_str(), check.own_commits), ("Got: fix it", 1));
    assert_eq!(g.uploaded(), "", "looking uploaded something");

    let before = git_says(&g.repo(), &["status", "--porcelain", "--branch"]);
    g.publish(&t, &there).unwrap();
    assert_eq!(g.uploaded(), format!("{} {}", t.branch, g.tip(&t)));
    assert_eq!(git_says(&g.repo(), &["status", "--porcelain", "--branch"]), before);
    let pull = &g.state()["pulls"][0];
    assert_eq!(
        (&pull["title"], &pull["body"], &pull["head"], &pull["base"]),
        (&json!("A title"), &json!("A text"), &json!(t.branch), &json!(g.base()))
    );
    assert_eq!(g.task(&t).pull_request, "https://github.com/ana/shop/pull/1");
    assert!(!engine.pull_offer(&t.id).unwrap().is_behind);
}

#[test]
fn what_is_done_after_the_pull_request_goes_to_the_same_one() {
    let g = OnGithub::new();
    let t = g.closed("fix it");
    g.publish(&t, &g.seen(&t)).unwrap();
    g.0.engine.send(&t.id, Prompt { text: "permission ls".into(), ..Default::default() }).unwrap();
    let asks = g.0.wait_for(&t.id, Status::Permission);
    g.0.engine.answer(&t.id, &Bench::id(&asks), true, None, false).unwrap();
    g.0.wait_for(&t.id, Status::Review);
    g.0.engine.close(&t.id, true).unwrap();
    assert!(g.0.engine.pull_offer(&t.id).unwrap().is_behind);
    let seen = g.seen(&t);
    assert_eq!(seen.url, "https://github.com/ana/shop/pull/1");
    g.publish(&t, &seen).unwrap();
    assert_eq!(g.uploaded(), format!("{} {}", t.branch, g.tip(&t)));
    assert_eq!(g.state()["pulls"].as_array().unwrap().len(), 1);
    assert!(!g.0.engine.pull_offer(&t.id).unwrap().is_behind);
}

#[test]
fn a_pull_request_closed_on_github_leaves_room_for_another() {
    let g = OnGithub::new();
    let t = g.closed("fix it");
    let is = || g.0.engine.pull_state(&t.id).unwrap();
    assert_eq!(is(), None);
    g.publish(&t, &g.seen(&t)).unwrap();
    assert_eq!(is(), Some(PullState::Open));
    let turn = |key: &str, value: Value| {
        let mut state = g.state();
        state["pulls"][0][key] = value;
        g.is(state);
    };
    turn("state", json!("closed"));
    assert_eq!(is(), Some(PullState::Closed));
    let seen = g.seen(&t);
    assert_eq!(seen.url, "", "that one takes nothing else");
    g.publish(&t, &seen).unwrap();
    assert_eq!(g.task(&t).pull_request, "https://github.com/ana/shop/pull/2");
    assert_eq!(is(), Some(PullState::Open));
    // GitHub calls a merged one closed too.
    let mut state = g.state();
    state["pulls"][1]["state"] = json!("closed");
    state["pulls"][1]["merged"] = json!(true);
    g.is(state);
    assert_eq!(is(), Some(PullState::Merged));
    g.change("offline", json!(true));
    assert_eq!(g.0.engine.pull_state(&t.id).unwrap_err().reason, Reason::GithubSilent);
}

#[test]
fn a_pull_request_that_was_left_halfway_is_found_and_not_made_twice() {
    let g = OnGithub::new();
    let t = g.closed("fix it");
    let seen = g.seen(&t);
    // The branch goes up, and GitHub does not want the rest.
    g.change("refuses", json!("No commits between them"));
    let e = g.publish(&t, &seen).unwrap_err();
    assert_eq!(e, Reason::PullFailed.with("No commits between them"));
    assert_eq!(g.task(&t).pull_request, "");
    g.change("refuses", Value::Null);
    g.publish(&t, &seen).unwrap();

    // As if Lacrax had closed with it made, before writing it down.
    g.0.engine.db().set_pull(&t.id, "", "").unwrap();
    // It is no longer what the person saw: a second one would be made.
    assert_eq!(g.publish(&t, &seen).unwrap_err().reason, Reason::PullChanged);
    let seen = g.seen(&t);
    assert_eq!(g.task(&t).pull_request, seen.url);
    assert_eq!(g.state()["pulls"].as_array().unwrap().len(), 1);
}

#[test]
fn two_presses_at_once_make_one_pull_request() {
    let g = OnGithub::new();
    let t = g.closed("fix it");
    let seen = g.seen(&t);
    // Long enough for the second one to ask before the first one ends.
    g.change("slow", json!(1500));
    assert_eq!(at_once(|| g.publish(&t, &seen).is_ok()), 1);
    assert_eq!(g.state()["pulls"].as_array().unwrap().len(), 1);
}

#[test]
fn looking_while_it_uploads_does_not_forget_what_was_uploaded() {
    let g = OnGithub::new();
    let t = g.closed("fix it");
    g.publish(&t, &g.seen(&t)).unwrap();
    let url = g.task(&t).pull_request;
    g.0.engine.db().set_pull(&t.id, "", "").unwrap();
    g.change("slow_look", json!(1500));
    std::thread::scope(|s| {
        let look = s.spawn(|| g.seen(&t));
        sleep(Duration::from_millis(1000));
        // The upload ends while GitHub is still answering.
        g.0.engine.db().set_pull(&t.id, "", "its commit").unwrap();
        assert_eq!(look.join().unwrap().url, url);
    });
    assert_eq!(g.task(&t).uploaded, "its commit");
}

#[test]
fn nothing_is_uploaded_when_it_is_not_what_the_person_saw() {
    let g = OnGithub::new();
    let t = g.closed("fix it");
    let seen = g.seen(&t);
    let changes = [
        ("visibility", json!("PUBLIC"), Reason::PullChanged),
        ("login", json!("another"), Reason::PullChanged),
        ("branches", json!([]), Reason::PullChanged),
        ("permission", json!("READ"), Reason::RepoReadOnly),
        ("offline", json!(true), Reason::GithubSilent),
        ("login", Value::Null, Reason::GithubSignedOut),
    ];
    for (key, value, reason) in changes {
        let before = g.state();
        g.change(key, value);
        assert_eq!(g.publish(&t, &seen).unwrap_err().reason, reason, "{key}");
        g.is(before);
    }
    git_in(&g.repo(), &["remote", "set-url", "origin", "https://github.com/other/shop.git"]);
    assert_eq!(g.publish(&t, &seen).unwrap_err().reason, Reason::PullChanged);
    git_in(&g.repo(), &["remote", "set-url", "origin", "https://gitlab.com/ana/shop.git"]);
    assert_eq!(g.publish(&t, &seen).unwrap_err().reason, Reason::NotOnGithub);
    assert_eq!(g.0.engine.pull_offer(&t.id).unwrap().repo, "");
    assert_eq!((g.uploaded().as_str(), &g.state()["pulls"]), ("", &Value::Null));
}

#[test]
fn a_key_that_the_agent_put_in_a_commit_never_leaves() {
    let g = OnGithub::new();
    fill(&g.repo(), &[(".gitignore", ".env\n")], &[(".env", "KEY=1")]);
    let t = g.0.wait_for(&g.0.create("fix it").id, Status::Review);
    let copy = Path::new(&t.folder);
    git_in(copy, &["add", "--force", ".env"]);
    git_in(copy, &["commit", "-qm", "by mistake"]);
    git_in(copy, &["rm", "-q", "--cached", ".env"]);
    git_in(copy, &["commit", "-qm", "take it out"]);
    g.0.engine.close(&t.id, true).unwrap();
    let e = g.0.engine.check_pull(&t.id).unwrap_err();
    assert_eq!(e, Reason::KeysInBranch.with(".env"));
    let seen = PullTarget {
        login: "ana".into(),
        repo: "ana/shop".into(),
        is_public: false,
        base: g.base(),
        url: String::new(),
    };
    assert_eq!(g.publish(&t, &seen).unwrap_err().reason, Reason::KeysInBranch);
    assert_eq!(g.uploaded(), "");
}

#[test]
fn github_says_whose_session_it_has_or_what_is_missing() {
    let g = OnGithub::new();
    let engine = &g.0.engine;
    let is = |state, login: &str| Github { state, login: login.into() };
    assert_eq!(engine.github().unwrap(), is(Connection::Ready, "ana"));
    let repos = engine.project_repos().unwrap();
    assert_eq!(repos.iter().map(|p| p.repo.as_str()).collect::<Vec<_>>(), ["ana/shop"]);
    g.change("login", Value::Null);
    assert_eq!(engine.github().unwrap(), is(Connection::SignedOut, ""));
    // It signs in without asking anything first. Out of Windows it takes a terminal, and a screen.
    #[cfg(windows)]
    engine.sign_in_github().unwrap();
    #[cfg(unix)]
    g.change("login", json!("ana"));
    let t0 = Instant::now();
    while engine.github().unwrap().state != Connection::Ready {
        assert!(t0.elapsed() < Duration::from_secs(20), "it never signed in");
        sleep(Duration::from_millis(100));
    }
    g.change("offline", json!(true));
    assert_eq!(engine.github().unwrap_err().reason, Reason::GithubSilent);
    let gone = Settings { gh: "C:/nowhere/gh.exe".into(), ..engine.db().settings() };
    engine.db().set_data(Key::Settings, &gone).unwrap();
    assert_eq!(engine.github().unwrap(), is(Connection::Missing, ""));
}
