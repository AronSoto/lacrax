pub mod claude;
mod commands;
#[cfg(test)]
mod contract;
pub mod db;
pub mod engine;
pub mod git;
mod log;
mod notices;
pub mod permissions;
pub mod problem;
mod update;
mod window;

use engine::{Engine, Event};
use problem::{Problem, Reason};
use std::{
    path::PathBuf,
    process::Command,
    sync::Arc,
    thread,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{Emitter, Manager};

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

fn forward(app: &tauri::AppHandle, e: Event) {
    let _ = match e {
        Event::Tasks => app.emit("tasks", ()),
        Event::Account => app.emit("account", ()),
        Event::Conversation(id) => app.emit("conversation", id),
        Event::Trouble(problem) => app.emit("trouble", problem),
        Event::Notice(notice) => {
            let focused =
                app.get_webview_window("main").is_some_and(|v| v.is_focused().unwrap_or(false));
            if focused {
                return;
            }
            // The window writes it, in its language, and asks for it with `notify`.
            app.emit("notice", notice)
        }
        Event::Settled(task) => {
            notices::remove(&app.config().identifier, &task);
            Ok(())
        }
    };
}

/// Why there is no engine: the window opens all the same and explains it.
pub struct StartupProblem(pub Problem);

fn open_engine(app: &tauri::App) -> Res<Arc<Engine>> {
    let unavailable = |e: &dyn std::fmt::Display| Reason::HomeUnavailable.with(e);
    let home: PathBuf = match std::env::var_os("LACRAX_HOME") {
        Some(c) => c.into(),
        None => app.path().home_dir().map_err(|e| unavailable(&e))?.join(".lacrax"),
    };
    let program = std::env::current_exe().map_err(|e| unavailable(&e))?;
    let handle = app.handle().clone();
    let engine = Engine::new(home.clone(), program.clone(), move |e| forward(&handle, e))?;
    let id = app.config().identifier.clone();
    thread::spawn(move || notices::introduce(&id, &program, &home));
    Ok(Arc::new(engine))
}

fn start(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let mut theme = String::from("system");
    let mut place = None;
    match open_engine(app) {
        Ok(engine) => {
            theme = engine.db().settings().theme;
            place = engine.db().data("window");
            app.manage(engine.clone());
            // What was in use, or half done, when Lacrax closed.
            let copies = engine.clone();
            thread::spawn(move || copies.release_copies());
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
    // Here and not by Tauri ("create": false): it asks for the engine as soon as it opens.
    Ok(window::open(app, &theme, place, |app| {
        window::remember_place(app);
        update::install_on_close(app);
    })?)
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| window::bring_to_front(app)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(update::FoundUpdate::default())
        .setup(|app| start(app))
        .invoke_handler(tauri::generate_handler![
            commands::load_state,
            commands::claude_info,
            commands::refresh_account,
            commands::sign_in,
            commands::model_records,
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
            commands::download_update,
            commands::dismiss_news,
            commands::notify,
            commands::install_update
        ])
        .run(tauri::generate_context!())
        .expect("Lacrax could not open");
}
