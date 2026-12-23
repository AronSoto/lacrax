pub mod claude;
mod commands;
pub mod db;
pub mod engine;
pub mod git;
pub mod permissions;
mod update;

use engine::{Engine, Event};
use std::{
    process::Command,
    sync::Arc,
    thread,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{Emitter, Manager, WebviewWindowBuilder};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_notification::NotificationExt;

pub type Res<T> = Result<T, String>;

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
        Event::Notice { task, title, body } => {
            let focused =
                app.get_webview_window("main").is_some_and(|v| v.is_focused().unwrap_or(false));
            if !focused {
                let _ =
                    app.notification().builder().title(title).body(body).extra("task", task).show();
            }
            Ok(())
        }
    };
}

fn start(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let home = match std::env::var_os("LACRAX_HOME") {
        Some(c) => c.into(),
        None => app.path().home_dir()?.join(".lacrax"),
    };
    let handle = app.handle().clone();
    let engine =
        Arc::new(Engine::new(home, std::env::current_exe()?, move |e| forward(&handle, e))?);
    app.manage(engine.clone());
    let handle = app.handle().clone();
    app.notification().on_action(move |a| {
        bring_to_front(&handle);
        if let Some(task) = a.notification().and_then(|n| n.extra().get("task")) {
            let _ = handle.emit("open-task", task);
        }
    })?;
    // Here and not by Tauri ("create": false): without an engine it would be an empty window.
    WebviewWindowBuilder::from_config(app.handle(), &app.config().app.windows[0])?.build()?;
    thread::spawn(move || {
        loop {
            engine.tick();
            thread::sleep(Duration::from_millis(400));
        }
    });
    Ok(())
}

/// The program has no console: a failure that is not shown looks like nothing happened.
fn explain_and_exit(app: &tauri::AppHandle, reason: String) {
    let handle = app.clone();
    app.dialog()
        .message(reason)
        .title("Lacrax no se pudo abrir")
        .kind(MessageDialogKind::Error)
        .buttons(MessageDialogButtons::OkCustom("Cerrar".into()))
        .show(move |_| handle.exit(1));
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| bring_to_front(app)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(update::FoundUpdate::default())
        .setup(|app| {
            if let Err(reason) = start(app) {
                explain_and_exit(app.handle(), reason.to_string());
            }
            Ok(())
        })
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
            commands::install_update
        ])
        .run(tauri::generate_context!())
        .expect("no se pudo abrir Lacrax");
}
