//! What the window can ask for. `src/lib/api.ts` is its other half.

use super::{
    closing, diagnosis, menu, notices,
    tray::{self, TrayLine, TrayWords},
    update::{self, Back, FoundUpdate},
    window,
};
use crate::{
    StartupProblem,
    ai::{Ai, Message},
    common::{Problem, Reason, Res, no_window},
    db::{Key, ModelRecord, Pinnable, Project, Settings, Task},
    engine::{
        self, AgentPage, AppState, Engine, Looked, Loss, NewAgent, ProjectPage, ProjectRepo,
        Prompt, PullCheck, PullOffer, Said,
    },
    git,
    github::{Github, PullState, PullTarget},
};
use serde::Serialize;
use std::{
    path::{Path, PathBuf},
    process::Command,
    sync::Arc,
    thread,
};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_opener::OpenerExt;

type Backend<'a> = State<'a, Arc<Engine>>;

#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub(crate) struct ProgramInfo {
    path: String,
    version: String,
    /// How many days ago it brought this version, when that is up to it and not to its app.
    days: Option<u32>,
    error: Option<Problem>,
}

#[tauri::command(async)]
pub(crate) fn load_state(app: AppHandle) -> Res<AppState> {
    match app.try_state::<Arc<Engine>>() {
        Some(engine) => engine.load_state(),
        None => Err(app.state::<StartupProblem>().0.clone()),
    }
}

#[tauri::command(async)]
pub(crate) fn diagnosis(app: AppHandle) -> String {
    let engine = app.try_state::<Arc<Engine>>();
    let trouble = app.try_state::<StartupProblem>();
    diagnosis::write(engine.as_ref().map(|e| e.as_ref()), trouble.as_ref().map(|t| &t.0))
}

#[tauri::command(async)]
pub(crate) fn program_info(engine: Backend, ai: Ai) -> ProgramInfo {
    let found = engine.program(ai).and_then(|p| Ok((ai.version(&p)?, p)));
    match found {
        Ok((version, p)) => {
            ProgramInfo { path: p.display().to_string(), version, days: ai.age(&p), error: None }
        }
        Err(error) => ProgramInfo {
            path: String::new(),
            version: String::new(),
            days: None,
            error: Some(error),
        },
    }
}

#[tauri::command(async)]
pub(crate) fn refresh_account(engine: Backend, ai: Ai) -> Res<()> {
    engine.refresh_account(ai)
}

#[tauri::command(async)]
pub(crate) fn update_program(engine: Backend, ai: Ai) -> Res<()> {
    engine.update_program(ai)
}

#[tauri::command(async)]
pub(crate) fn sign_in(engine: Backend, ai: Ai) -> Res<()> {
    engine.sign_in(ai)
}

#[tauri::command(async)]
pub(crate) fn model_records(engine: Backend) -> Res<Vec<ModelRecord>> {
    engine.db().model_records()
}

#[tauri::command(async)]
pub(crate) fn add_project(engine: Backend, path: String) -> Res<Project> {
    engine.add_project(Path::new(&path))
}

#[tauri::command(async)]
pub(crate) fn remove_project(engine: Backend, project: String) -> Res<()> {
    engine.remove_project(&project)
}

#[tauri::command(async)]
pub(crate) fn rename_project(engine: Backend, project: String, name: String) -> Res<()> {
    engine.rename_project(&project, &name)
}

/// At the top of its part of the sidebar, or where it was.
#[tauri::command(async)]
pub(crate) fn pin(engine: Backend, what: Pinnable, id: String, on: bool) -> Res<()> {
    engine.pin(what, &id, on)
}

#[tauri::command(async)]
pub(crate) fn project_page(engine: Backend, project: String) -> Res<ProjectPage> {
    engine.project_page(&project)
}

#[tauri::command(async)]
pub(crate) fn build_agent(engine: Backend, prompt: Prompt, own: NewAgent) -> Res<String> {
    engine.build_agent(prompt, own)
}

#[tauri::command(async)]
pub(crate) fn bring_agent(engine: Backend, path: String) -> Res<String> {
    engine.bring_agent(Path::new(&path))
}

#[tauri::command(async)]
pub(crate) fn agent_page(engine: Backend, agent: String) -> Res<AgentPage> {
    engine.agent_page(&agent)
}

#[tauri::command(async)]
pub(crate) fn tell_agent(engine: Backend, agent: String, prompt: Prompt) -> Res<()> {
    engine.tell_agent(&agent, prompt)
}

#[tauri::command(async)]
pub(crate) fn ask_agent_again(engine: Backend, agent: String, prompt: Prompt) -> Res<()> {
    engine.ask_agent_again(&agent, prompt)
}

#[tauri::command(async)]
pub(crate) fn stop_agent(engine: Backend, agent: String) -> Res<()> {
    engine.stop_agent(&agent)
}

/// `seen` is what acts by itself in what the person had in front: nothing else is approved.
#[tauri::command(async)]
pub(crate) fn approve_agent(
    engine: Backend,
    agent: String,
    proposal: String,
    seen: String,
) -> Res<()> {
    engine.approve_agent(&agent, &proposal, &seen)
}

#[tauri::command(async)]
pub(crate) fn discard_proposal(engine: Backend, agent: String) -> Res<()> {
    engine.discard_proposal(&agent)
}

#[tauri::command(async)]
pub(crate) fn delete_agent(engine: Backend, agent: String) -> Res<()> {
    engine.delete_agent(&agent)
}

/// The id of the new one.
#[tauri::command(async)]
pub(crate) fn duplicate_agent(engine: Backend, agent: String) -> Res<String> {
    engine.duplicate_agent(&agent)
}

#[tauri::command(async)]
pub(crate) fn set_agent_look(
    engine: Backend,
    agent: String,
    name: String,
    job: String,
    face: String,
) -> Res<()> {
    engine.set_agent_look(&agent, &name, &job, &face)
}

/// What the person chose in their folders, or dropped on the window.
#[tauri::command(async)]
pub(crate) fn look_at(paths: Vec<PathBuf>) -> Res<Looked> {
    engine::look_at(&paths)
}

#[tauri::command(async)]
pub(crate) fn set_agent_options(
    engine: Backend,
    agent: String,
    ai: Ai,
    model: String,
    effort: String,
    permissions: String,
) -> Res<()> {
    engine.set_agent_options(&agent, ai, &model, &effort, &permissions)
}

#[tauri::command(async)]
pub(crate) fn turn_hook(engine: Backend, agent: String, hook: String, on: bool) -> Res<()> {
    engine.turn_hook(&agent, &hook, on)
}

#[tauri::command(async)]
pub(crate) fn save_task(engine: Backend, project: String, prompt: Prompt) -> Res<()> {
    engine.save_task(&project, &prompt)
}

#[tauri::command(async)]
pub(crate) fn forget_saved(app: AppHandle, engine: Backend, saved: String) -> Res<()> {
    engine.db().forget_saved(&saved)?;
    let _ = app.emit("tasks", ());
    Ok(())
}

#[tauri::command(async)]
pub(crate) fn create_task(engine: Backend, project: String, prompt: Prompt) -> Res<Task> {
    let task = engine.create(&project, prompt)?;
    name(&engine, &task.id);
    Ok(task)
}

/// Apart: its AI takes a couple of seconds, and nobody waits for a title.
fn name(engine: &Backend, task: &str) {
    let (engine, task) = (engine.inner().clone(), task.to_owned());
    thread::spawn(move || engine.name(&task));
}

#[tauri::command(async)]
pub(crate) fn rename_task(engine: Backend, task: String, title: String) -> Res<()> {
    engine.rename(&task, &title)
}

#[tauri::command(async)]
pub(crate) fn delete_task(engine: Backend, task: String) -> Res<()> {
    engine.delete(&task)
}

#[tauri::command(async)]
pub(crate) fn send_message(
    engine: Backend,
    task: String,
    prompt: Prompt,
    at_work: bool,
) -> Res<()> {
    if at_work { engine.send_at_work(&task, prompt) } else { engine.send(&task, prompt) }?;
    // A greeting said nothing to name it by.
    name(&engine, &task);
    Ok(())
}

/// What its agent has not read yet, for the person to write it again.
#[tauri::command(async)]
pub(crate) fn take_back(engine: Backend, task: String, said: String) -> Res<Option<Said>> {
    engine.take_back(&task, &said)
}

#[tauri::command(async)]
pub(crate) fn see_task(engine: Backend, task: String) -> Res<()> {
    engine.see(&task)
}

#[tauri::command(async)]
pub(crate) fn answer_permission(
    engine: Backend,
    task: String,
    request: String,
    allow: bool,
    message: Option<String>,
    always: bool,
) -> Res<()> {
    engine.answer(&task, &request, allow, message.as_deref(), always)
}

#[tauri::command(async)]
pub(crate) fn stop_task(engine: Backend, task: String) -> Res<()> {
    engine.stop(&task)
}

#[tauri::command(async)]
pub(crate) fn resume_task(
    engine: Backend,
    task: String,
    prompt: Prompt,
    otherwise: String,
) -> Res<()> {
    engine.resume(&task, prompt, &otherwise)
}

#[tauri::command(async)]
pub(crate) fn wait_for_limit(
    engine: Backend,
    task: String,
    prompt: Prompt,
    otherwise: String,
) -> Res<()> {
    engine.wait_for_limit(&task, prompt, &otherwise)
}

#[tauri::command(async)]
pub(crate) fn close_task(engine: Backend, task: String, done: bool) -> Res<()> {
    engine.close(&task, done)?;
    // Apart: a large copy takes a while to delete, and the person goes on.
    let engine = engine.inner().clone();
    thread::spawn(move || engine.release_copies());
    Ok(())
}

#[tauri::command(async)]
pub(crate) fn check_merge(engine: Backend, task: String) -> Res<git::MergeCheck> {
    engine.check_merge(&task)
}

#[tauri::command(async)]
pub(crate) fn merge_task(engine: Backend, task: String, into: String) -> Res<()> {
    engine.merge(&task, &into)
}

#[tauri::command(async)]
pub(crate) fn github_info(engine: Backend) -> Res<Github> {
    engine.github()
}

#[tauri::command(async)]
pub(crate) fn sign_in_github(engine: Backend) -> Res<()> {
    engine.sign_in_github()
}

#[tauri::command(async)]
pub(crate) fn project_repos(engine: Backend) -> Res<Vec<ProjectRepo>> {
    engine.project_repos()
}

#[tauri::command(async)]
pub(crate) fn pull_offer(engine: Backend, task: String) -> Res<PullOffer> {
    engine.pull_offer(&task)
}

#[tauri::command(async)]
pub(crate) fn check_pull(engine: Backend, task: String) -> Res<PullCheck> {
    engine.check_pull(&task)
}

#[tauri::command(async)]
pub(crate) fn pull_state(engine: Backend, task: String) -> Res<Option<PullState>> {
    engine.pull_state(&task)
}

/// `seen` is what the person had in front when they pressed it: nothing else is published.
#[tauri::command(async)]
pub(crate) fn publish_task(
    engine: Backend,
    task: String,
    seen: PullTarget,
    title: String,
    text: String,
) -> Res<()> {
    engine.publish(&task, &seen, &title, &text)
}

#[tauri::command(async)]
pub(crate) fn discard_loss(engine: Backend, task: String) -> Res<Loss> {
    engine.loss(&task)
}

#[tauri::command(async)]
pub(crate) fn discard_task(engine: Backend, task: String) -> Res<()> {
    engine.discard(&task)?;
    let engine = engine.inner().clone();
    thread::spawn(move || engine.release_copies());
    Ok(())
}

#[tauri::command(async)]
pub(crate) fn conversation(engine: Backend, task: String) -> Res<Vec<Message>> {
    engine.conversation(&task)
}

#[tauri::command(async)]
pub(crate) fn list_changes(engine: Backend, task: String) -> Res<Vec<git::FileChange>> {
    engine.work(&task, |work, base| work.changes(base))
}

#[tauri::command(async)]
pub(crate) fn file_diff(engine: Backend, task: String, path: String) -> Res<Vec<git::DiffLine>> {
    engine.work(&task, |work, base| work.diff(base, &path))
}

#[tauri::command(async)]
pub(crate) fn list_files(engine: Backend, task: String) -> Res<Vec<String>> {
    engine.work(&task, |work, _| work.files())
}

#[tauri::command(async)]
pub(crate) fn read_file(engine: Backend, task: String, path: String) -> Res<String> {
    engine.work(&task, |work, _| work.read(&path))
}

#[tauri::command(async)]
pub(crate) fn open_editor(engine: Backend, task: String) -> Res<()> {
    let folder = engine.db().task(&task)?.folder;
    open_in_editor(&engine, &folder)
}

/// Where a chat leaves the files that it writes.
#[tauri::command(async)]
pub(crate) fn open_folder(app: AppHandle, engine: Backend, task: String) -> Res<()> {
    let folder = engine.db().task(&task)?.folder;
    app.opener().open_path(folder, None::<&str>).map_err(|e| Reason::LinkFailed.with(e))
}

/// The folder of the person, and not the copy of a task.
#[tauri::command(async)]
pub(crate) fn open_project(engine: Backend, project: String) -> Res<()> {
    let folder = engine.db().project(&project)?.path;
    open_in_editor(&engine, &folder)
}

/// The same, where the system shows it.
#[tauri::command(async)]
pub(crate) fn open_project_folder(app: AppHandle, engine: Backend, project: String) -> Res<()> {
    let folder = engine.db().project(&project)?.path;
    app.opener().open_path(folder, None::<&str>).map_err(|e| Reason::LinkFailed.with(e))
}

/// One file of an agent, for the person to change it by hand.
#[tauri::command(async)]
pub(crate) fn open_agent_file(engine: Backend, agent: String, file: String) -> Res<()> {
    let file = engine.agent_file(&agent, &file)?;
    open_in_editor(&engine, &file.to_string_lossy())
}

/// Only of those that the page of the project shows.
#[tauri::command(async)]
pub(crate) fn open_project_file(engine: Backend, project: String, file: String) -> Res<()> {
    let is_shown = engine.project_page(&project)?.pieces.iter().any(|p| p.file == file);
    if !is_shown {
        return Err(Reason::FileUnreadable.with(file));
    }
    let folder = engine.db().project(&project)?.path;
    open_in_editor(&engine, &Path::new(&folder).join(file).to_string_lossy())
}

fn open_in_editor(engine: &Engine, folder: &str) -> Res<()> {
    let editor = engine.db().settings().editor;
    let program = match editor.as_str() {
        "cursor" => "cursor.cmd",
        _ => "code.cmd",
    };
    no_window(&mut Command::new(program)).arg(folder).spawn().map(drop).map_err(|_| {
        Reason::EditorMissing.with(if editor == "cursor" { "Cursor" } else { "VS Code" })
    })
}

#[tauri::command(async)]
pub(crate) fn open_link(app: AppHandle, url: String) -> Res<()> {
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err(Reason::LinkInvalid.into());
    }
    app.opener().open_url(url, None::<&str>).map_err(|e| Reason::LinkFailed.with(e))
}

#[tauri::command(async)]
pub(crate) fn save_settings(engine: Backend, settings: Settings) -> Res<()> {
    engine.db().set_data(Key::Settings, &settings)
}

#[tauri::command(async)]
pub(crate) fn revoke_command(engine: Backend, project: String, command: String) -> Res<()> {
    engine.db().revoke(&project, &command)
}

#[tauri::command]
pub(crate) async fn check_update(
    app: AppHandle,
    found: State<'_, FoundUpdate>,
) -> Res<Option<String>> {
    update::check(&app, &found).await
}

#[tauri::command]
pub(crate) async fn download_update(found: State<'_, FoundUpdate>) -> Res<()> {
    update::download(&found).await
}

/// `task` is the one that is open: it will be there again when Lacrax comes back.
#[tauri::command(async)]
pub(crate) fn install_update(app: AppHandle, found: State<FoundUpdate>, task: String) -> Res<()> {
    update::install(&app, &found, task, Back::Open)
}

#[tauri::command(async)]
pub(crate) fn dismiss_news(engine: Backend) -> Res<()> {
    engine.db().set_data(Key::News, &())
}

/// Without its icon there would be no way back to a window that is closed.
#[tauri::command(async)]
pub(crate) fn update_tray(app: AppHandle, words: TrayWords) {
    if tray::show(&app, words).is_err() && !tray::is_there(&app) {
        window::show_if_hidden(&app);
    }
}

/// What the menu next to the clock says. Nothing until the window has written it.
#[tauri::command(async)]
pub(crate) fn tray_words(app: AppHandle) -> Option<TrayWords> {
    tray::words(&app)
}

/// The menu is painted, and measures this.
#[tauri::command]
pub(crate) fn fit_tray_menu(app: AppHandle, height: f64) {
    menu::fit(&app, height);
}

#[tauri::command]
pub(crate) fn close_tray_menu(app: AppHandle) {
    menu::close(&app);
}

/// A line of the menu next to the clock.
#[tauri::command]
pub(crate) fn press_tray(app: AppHandle, line: TrayLine) {
    // Before the menu goes: the window that comes next takes its place in front.
    tray::press(&app, line);
    menu::close(&app);
}

/// Closes the window and nothing else, whatever the settings say.
#[tauri::command(async)]
pub(crate) fn stay_open(app: AppHandle) {
    closing::stay(&app);
}

/// The agents stop, and Lacrax closes.
#[tauri::command(async)]
pub(crate) fn quit(app: AppHandle) {
    closing::quit(&app);
}

/// A Windows notice, already written by the window. A click on it opens its task, if it has one.
#[tauri::command(async)]
pub(crate) fn notify(
    app: AppHandle,
    task: String,
    project: String,
    title: String,
    body: String,
) -> Res<()> {
    let (handle, open) = (app.clone(), task.clone());
    let on_click = move || {
        window::bring_to_front(&handle);
        if !open.is_empty() {
            let _ = handle.emit("open-task", &open);
        }
    };
    notices::show(&app.config().identifier, [&task, &project, &title, &body], on_click)
        .map_err(|e| Reason::NoticeFailed.with(e))
}
