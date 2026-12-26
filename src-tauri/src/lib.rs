pub mod ai;
pub mod claude;
pub mod codex;
pub mod common;
pub mod db;
mod desktop;
pub mod engine;
pub mod git;
pub mod github;

use common::{Problem, Reason, Res};
use db::Key;
use desktop::{closing, commands, menu, notices, tray, update, window};
use engine::{Engine, Event};
use std::{path::PathBuf, sync::Arc, thread, time::Duration};
use tauri::{Emitter, Manager};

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
    let home = common::make_home(home);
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
    let mut stays_hidden = false;
    match open_engine(app) {
        Ok(engine) => {
            theme = engine.db().settings().theme;
            place = engine.db().data(Key::Window);
            stays_hidden = update::is_back_hidden(&engine);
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
    Ok(window::open(app, &theme, place, stays_hidden, closing::close)?)
}

pub fn run() {
    #[cfg(unix)]
    common::learn_path();
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| window::bring_to_front(app)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(update::FoundUpdate::default())
        .manage(tray::Tray::default())
        .manage(menu::Menu::default())
        .setup(|app| start(app))
        .invoke_handler(tauri::generate_handler![
            commands::load_state,
            commands::diagnosis,
            commands::program_info,
            commands::refresh_account,
            commands::update_program,
            commands::sign_in,
            commands::model_records,
            commands::add_project,
            commands::remove_project,
            commands::rename_project,
            commands::pin,
            commands::project_page,
            commands::build_agent,
            commands::bring_agent,
            commands::agent_page,
            commands::tell_agent,
            commands::ask_agent_again,
            commands::stop_agent,
            commands::approve_agent,
            commands::discard_proposal,
            commands::delete_agent,
            commands::duplicate_agent,
            commands::set_agent_options,
            commands::set_agent_look,
            commands::look_at,
            commands::turn_hook,
            commands::open_agent_file,
            commands::open_project_file,
            commands::save_task,
            commands::forget_saved,
            commands::create_task,
            commands::send_message,
            commands::take_back,
            commands::see_task,
            commands::rename_task,
            commands::delete_task,
            commands::open_folder,
            commands::answer_permission,
            commands::stop_task,
            commands::resume_task,
            commands::wait_for_limit,
            commands::close_task,
            commands::check_merge,
            commands::merge_task,
            commands::github_info,
            commands::sign_in_github,
            commands::project_repos,
            commands::pull_offer,
            commands::check_pull,
            commands::pull_state,
            commands::publish_task,
            commands::discard_loss,
            commands::discard_task,
            commands::conversation,
            commands::list_changes,
            commands::file_diff,
            commands::list_files,
            commands::read_file,
            commands::open_editor,
            commands::open_project,
            commands::open_project_folder,
            commands::open_link,
            commands::save_settings,
            commands::revoke_command,
            commands::check_update,
            commands::download_update,
            commands::dismiss_news,
            commands::notify,
            commands::update_tray,
            commands::tray_words,
            commands::fit_tray_menu,
            commands::close_tray_menu,
            commands::press_tray,
            commands::stay_open,
            commands::quit,
            commands::install_update
        ])
        .run(tauri::generate_context!())
        .expect("Lacrax could not open");
}
