pub mod claude;
mod commands;
pub mod db;
pub mod engine;
pub mod git;
pub mod permissions;
pub mod problem;
mod update;

use engine::{Engine, Event};
use problem::{Problem, Reason};
use serde_json::json;
use std::{
    process::Command,
    sync::Arc,
    thread,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{Emitter, Manager, Theme, WebviewWindowBuilder, window::Color};
use tauri_plugin_notification::NotificationExt;

pub type Res<T> = Result<T, Problem>;

pub fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64)
}

/// Keeps each process from opening a console window.
pub(crate) fn no_window(c: &mut Command) -> &mut Command {
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(c, 0x0800_0000);
    c
}

fn bring_to_front(app: &tauri::AppHandle) {
    if let Some(v) = app.get_webview_window("main") {
        let _ = v.unminimize();
        let _ = v.show();
        let _ = v.set_focus();
    }
}

fn forward(app: &tauri::AppHandle, e: Event) {
    let _ = match e {
        Event::Tasks => app.emit("tasks", ()),
        Event::Usage => app.emit("usage", ()),
        Event::Conversation(id) => app.emit("conversation", id),
        Event::Notice { task, title, status, decision } => {
            let focused =
                app.get_webview_window("main").is_some_and(|v| v.is_focused().unwrap_or(false));
            if focused {
                return;
            }
            // The window writes it, in its language, and asks for it with `notify`.
            app.emit(
                "notice",
                json!({"task": task, "title": title, "status": status, "decision": decision}),
            )
        }
    };
}

/// Why there is no engine: the window opens all the same and explains it.
pub struct StartupProblem(pub Problem);

fn open_engine(app: &tauri::App) -> Res<Arc<Engine>> {
    let unavailable = |e: &dyn std::fmt::Display| Reason::HomeUnavailable.with(e);
    let home = match std::env::var_os("LACRAX_HOME") {
        Some(c) => c.into(),
        None => app.path().home_dir().map_err(|e| unavailable(&e))?.join(".lacrax"),
    };
    let program = std::env::current_exe().map_err(|e| unavailable(&e))?;
    let handle = app.handle().clone();
    Ok(Arc::new(Engine::new(home, program, move |e| forward(&handle, e))?))
}

/// `--background` in tokens.css. Without it the window is white until the page is painted.
const DARK: Color = Color(0x1a, 0x1b, 0x1e, 0xff);
const LIGHT: Color = Color(0xff, 0xff, 0xff, 0xff);

/// Hidden until it has the color of its theme: "dark", "light" or "system".
fn open_window(app: &tauri::App, theme: &str) -> tauri::Result<()> {
    // The page needs it before its first paint, and the settings take longer to arrive.
    let script = format!(
        "{{ const set = () => {{ const system = matchMedia('(prefers-color-scheme: light)').matches;
            const light = {theme:?} === 'light' || ({theme:?} === 'system' && system);
            document.documentElement.dataset.theme = light ? 'light' : 'dark'; }};
          if (document.documentElement) set();
          else new MutationObserver((_, o) => {{ if (document.documentElement) {{ o.disconnect(); set(); }} }})
            .observe(document, {{ childList: true }}); }}"
    );
    let window = WebviewWindowBuilder::from_config(app.handle(), &app.config().app.windows[0])?
        .initialization_script(script)
        .visible(false)
        .build()?;
    let light = theme == "light" || (theme == "system" && window.theme()? == Theme::Light);
    window.set_background_color(Some(if light { LIGHT } else { DARK }))?;
    window.show()?;
    window.set_focus()
}

fn start(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let mut theme = String::from("system");
    match open_engine(app) {
        Ok(engine) => {
            theme = engine.db().settings().theme;
            app.manage(engine.clone());
            thread::spawn(move || {
                loop {
                    engine.tick();
                    thread::sleep(Duration::from_millis(400));
                }
            });
        }
        Err(problem) => {
            app.manage(StartupProblem(problem));
        }
    }
    let handle = app.handle().clone();
    app.notification().on_action(move |a| {
        bring_to_front(&handle);
        if let Some(task) = a.notification().and_then(|n| n.extra().get("task")) {
            let _ = handle.emit("open-task", task);
        }
    })?;
    // Here and not by Tauri ("create": false): it asks for the engine as soon as it opens.
    Ok(open_window(app, &theme)?)
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| bring_to_front(app)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(update::FoundUpdate::default())
        .setup(|app| start(app))
        .invoke_handler(tauri::generate_handler![
            commands::load_state,
            commands::claude_info,
            commands::add_project,
            commands::create_task,
            commands::send_message,
            commands::answer_permission,
            commands::stop_task,
            commands::resume_task,
            commands::close_task,
            commands::conversation,
            commands::list_changes,
            commands::file_diff,
            commands::list_files,
            commands::read_file,
            commands::open_editor,
            commands::open_link,
            commands::save_settings,
            commands::revoke_command,
            commands::external_sessions,
            commands::check_update,
            commands::notify,
            commands::install_update
        ])
        .run(tauri::generate_context!())
        .expect("Lacrax could not open");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_window_is_born_with_the_color_of_the_page() {
        let tokens = include_str!("../../src/styles/tokens.css");
        let declared: Vec<&str> =
            tokens.lines().filter_map(|l| l.trim().strip_prefix("--background: ")).collect();
        let hex = |c: Color| format!("#{:02x}{:02x}{:02x};", c.0, c.1, c.2);
        assert_eq!(declared, [hex(DARK), hex(LIGHT)]);
    }
}
