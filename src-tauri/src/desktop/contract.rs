//! What the window and this program agree on. The types are written here once, and it reads them.

use super::{Cue, commands, tray};
use crate::{
    ai::{self, permissions},
    claude, common, db, engine, git, github,
};
use std::collections::BTreeSet;
use ts_rs::{Config, TS};

const WINDOW: &str = include_str!("../../../src/lib/backend.ts");

/// A number of the window is exact up to 2^53: enough for dates in milliseconds and for tokens.
fn types() -> String {
    let cfg = &Config::new().with_large_int("number");
    macro_rules! declare {
        ($($t:ty),* $(,)?) => { [$(<$t as TS>::decl(cfg)),*] };
    }
    let declared = declare![
        ai::Ai,
        db::Project,
        db::Pinnable,
        db::Status,
        db::Task,
        db::Agent,
        db::SavedTask,
        db::Settings,
        db::AllowedCommand,
        engine::AppState,
        engine::AiAccount,
        engine::SpentLimit,
        engine::ImageAttachment,
        db::Attached,
        engine::Looked,
        engine::Prompt,
        engine::Said,
        engine::Review,
        engine::Notice,
        permissions::RequestKind,
        permissions::PermissionRequest,
        permissions::Denier,
        ai::Question,
        ai::Account,
        ai::Model,
        ai::Limit,
        db::ModelRecord,
        ai::MessageKind,
        ai::Verb,
        ai::Doing,
        engine::News,
        ai::Message,
        git::FileChange,
        git::DiffLine,
        git::Fit,
        git::MergeCheck,
        engine::Loss,
        github::Connection,
        github::Github,
        github::PullTarget,
        github::PullState,
        engine::PullOffer,
        engine::PullCheck,
        engine::ProjectRepo,
        common::Reason,
        common::Problem,
        commands::ProgramInfo,
        claude::PieceKind,
        claude::Doc,
        claude::Piece,
        engine::FileEdit,
        engine::Suggestion,
        engine::Made,
        engine::NewAgent,
        engine::Stage,
        engine::Talk,
        engine::AgentPage,
        engine::ProjectPage,
        tray::TrayPlan,
        tray::TrayWords,
        tray::TrayLine,
        Cue,
    ];
    let mut text = String::from(
        "// Written by `pnpm types` from the types that src-tauri/src/desktop/contract.rs lists\n\n",
    );
    for line in declared.iter().flat_map(|d| ["\n\nexport ", d]).flat_map(str::lines) {
        // The notes of Rust stay, as the comments this repository writes
        match line.trim() {
            "/**" | "*/" => {}
            note if note.starts_with("* ") => text.push_str(&format!("// {}\n", &note[2..])),
            _ => text.push_str(&format!("{line}\n")),
        }
    }
    text.push_str(
        "// What the person is asked for: which fields come depends on the status of the task\n\
         export type Decision = Partial<PermissionRequest & Question & Review & SpentLimit & Problem>;\n",
    );
    text
}

/// Prettier lays the file out its own way: only what it says counts.
fn meaning(text: &str) -> String {
    text.chars().filter(|c| !c.is_whitespace() && !",;|\"'()".contains(*c)).collect()
}

#[test]
fn the_window_reads_the_types_of_today() {
    assert!(meaning(WINDOW) == meaning(&types()), "src/lib/backend.ts is old: run pnpm types");
}

#[test]
#[ignore = "pnpm types runs it to write the file"]
fn write_the_types() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../src/lib/backend.ts");
    std::fs::write(path, types()).unwrap();
}

#[test]
fn the_window_asks_only_for_commands_that_exist() {
    let after = |text: &'static str, mark: &'static str, end: char| -> BTreeSet<&'static str> {
        text.split(mark).skip(1).filter_map(|rest| rest.split(end).next()).collect()
    };
    let handler = include_str!("../lib.rs").split("generate_handler![").nth(1).unwrap();
    let handler = handler.split(']').next().unwrap();
    let offered: BTreeSet<_> =
        after(handler, "commands::", '\n').into_iter().map(|c| c.trim_end_matches(',')).collect();
    // invoke<Task>('create_task', ...)
    let asked = include_str!("../../../src/lib/api.ts")
        .split("invoke<")
        .skip(1)
        .filter_map(|rest| rest.split('\'').nth(1))
        .collect::<BTreeSet<_>>();
    assert!(offered.len() > 20, "the list of commands was not found in lib.rs");
    assert_eq!(asked, offered);
}
