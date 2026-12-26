//! What helps to understand a problem, to paste in an Issue: in English, and with nothing private.

use crate::{
    ai::Ai,
    common::{Problem, Reason, Res},
    db::{Status, Task},
    engine::Engine,
    git, github,
};
use std::collections::BTreeMap;
use sysinfo::System;

/// The last problems that fit in a glance.
const LAST: usize = 10;

const WEB_VIEW: &str = if cfg!(windows) {
    "WebView2"
} else if cfg!(target_os = "macos") {
    "WebKit"
} else {
    "WebKitGTK"
};

/// `trouble` is why there is no engine, if there is none.
pub(super) fn write(engine: Option<&Engine>, trouble: Option<&Problem>) -> String {
    let system = System::long_os_version().unwrap_or_default();
    let build = System::kernel_version().unwrap_or_default();
    let web = tauri::webview_version();
    let mut lines = vec![
        format!("Lacrax {}", env!("CARGO_PKG_VERSION")),
        format!("{system} ({build})"),
        format!("{WEB_VIEW} {}", web.as_deref().unwrap_or("unknown")),
    ];
    if let Some(problem) = trouble {
        lines.push(format!("Could not open: {:?}", problem.reason));
    }
    lines.push(program("Git", git::version()));
    if let Some(engine) = engine {
        for (name, ai) in [("Claude Code", Ai::Claude), ("Codex", Ai::Codex)] {
            lines.push(program(name, engine.program(ai).and_then(|p| ai.version(&p))));
        }
        let settings = engine.db().settings();
        lines.push(program(
            "GitHub CLI",
            github::locate(&settings.gh).and_then(|gh| github::version(&gh)),
        ));
        lines.push(format!("Language {}, theme {}", settings.language, settings.theme));
        let (projects, tasks) = {
            let db = engine.db();
            (db.projects().unwrap_or_default().len(), db.tasks().unwrap_or_default())
        };
        lines.push(format!("\nProjects {projects}\nTasks {}", count(&tasks)));
        let last = engine.last_problems(LAST);
        let title =
            if last.is_empty() { "No problems written down" } else { "Last problems (UTC)" };
        lines.push(format!("\n{title}"));
        lines.extend(last);
    }
    lines.join("\n")
}

/// Only the kind of the problem: its detail can name a folder of the person.
fn program(name: &str, version: Res<String>) -> String {
    match version {
        Ok(version) => format!("{name} {version}"),
        Err(Problem { reason: Reason::GithubMissing | Reason::CodexMissing, .. }) => {
            format!("{name} is not installed")
        }
        Err(Problem { reason, .. }) => format!("{name}: {reason:?}"),
    }
}

fn count(tasks: &[Task]) -> String {
    let mut by_status = BTreeMap::new();
    for Task { status, .. } in tasks {
        let name = serde_json::to_value::<Status>(*status).unwrap_or_default();
        *by_status.entry(name.as_str().unwrap_or_default().to_owned()).or_insert(0) += 1;
    }
    let all: Vec<_> = by_status.iter().map(|(name, n)| format!("{n} {name}")).collect();
    if all.is_empty() { "none".into() } else { all.join(", ") }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{common::TestFolder, db::Key};

    #[test]
    fn it_says_what_happened_and_never_where() {
        let home = TestFolder::new();
        let logs = home.join("logs");
        std::fs::create_dir_all(&logs).unwrap();
        let engine = Engine::new(home.to_path_buf(), "no-program".into(), |_| {}).unwrap();
        let settings = crate::db::Settings {
            claude: r"C:\Users\ana\claude.exe".into(),
            codex: r"C:\Users\ana\codex.exe".into(),
            gh: r"C:\Users\ana\gh.exe".into(),
            ..Default::default()
        };
        engine.db().set_data(Key::Settings, &settings).unwrap();
        let written = "2026-12-24 18:02:11.5 +00:00:00 task 1f3a: GitFailed, fatal: C:/Users/ana/shop\n\
                       2026-12-24 a second line of the same: Secret, plans of ana\n\
                       2026-12-24 19:00:00.0 +00:00:00 copy of 1f3a: ana, in use\n\
                       2026-12-24 20:41:09.1 +00:00:00 watching: HistoryError, ana";
        std::fs::write(logs.join("lacrax.log"), written).unwrap();
        let text = write(Some(&engine), None);
        assert!(text.starts_with(&format!("Lacrax {}\n", env!("CARGO_PKG_VERSION"))), "{text}");
        assert!(text.contains("Tasks none"), "{text}");
        let last = "Last problems (UTC)\n2026-12-24 18:02 GitFailed\n2026-12-24 20:41 HistoryError";
        assert!(text.ends_with(last), "{text}");
        assert!(!text.contains("ana") && !text.contains("Secret"), "{text}");
    }

    #[test]
    fn it_also_works_when_lacrax_could_not_open() {
        let problem = Reason::HistoryDamaged.with(r"C:\Users\ana\.lacrax\lacrax.db");
        let text = write(None, Some(&problem));
        assert!(text.contains("Could not open: HistoryDamaged"), "{text}");
        assert!(!text.contains("ana"), "{text}");
    }
}
