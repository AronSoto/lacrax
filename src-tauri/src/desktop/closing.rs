//! Closing the window leaves Lacrax next to the clock. Quitting stops the agents, and asks before.

use super::{Cue, tray, update, window};
use crate::engine::Engine;
use std::{
    sync::{Arc, Mutex},
    thread,
};
use tauri::{AppHandle, Emitter, Manager, State};

/// What the window has already been told, so it is told once.
const TOLD: &str = "told-it-stays";

/// One at a time: a second press on the same button does nothing.
static ONE: Mutex<()> = Mutex::new(());

/// Away from the thread of the window, which the watcher may be waiting for.
fn apart(app: &AppHandle, what: impl FnOnce(&AppHandle) + Send + 'static) {
    let app = app.clone();
    thread::spawn(move || {
        if let Ok(_one) = ONE.try_lock() {
            what(&app);
        }
    });
}

fn engine(app: &AppHandle) -> Option<State<'_, Arc<Engine>>> {
    app.try_state()
}

/// The person closes the window.
pub fn close(app: &AppHandle) {
    apart(app, |app| {
        let stays = engine(app).is_some_and(|e| e.db().settings().stay_open);
        if stays && tray::is_there(app) { hide(app) } else { ask(app) }
    });
}

/// The person asks to quit, from the menu next to the clock.
pub fn leave(app: &AppHandle) {
    apart(app, ask);
}

/// Goes on with no window: somebody has to be there to say that an agent needs the person.
pub fn stay(app: &AppHandle) {
    apart(app, hide);
}

/// The person knows that the agents stop here.
pub fn quit(app: &AppHandle) {
    apart(app, stop_and_exit);
}

/// Also with no agent at work: one that waits its turn could start right now, unseen.
fn stop_and_exit(app: &AppHandle) {
    if let Some(engine) = engine(app) {
        engine.stop_all();
    }
    exit(app);
}

fn hide(app: &AppHandle) {
    if !tray::is_there(app) {
        return;
    }
    window::remember_place(app);
    update::install_on_close(app, update::Back::Hidden);
    window::hide(app);
    let Some(engine) = engine(app) else { return };
    let db = engine.db();
    if db.data::<bool>(TOLD).is_none() {
        let _ = db.set_data(TOLD, &true);
        drop(db);
        let _ = app.emit("cue", Cue::Stays);
    }
}

fn ask(app: &AppHandle) {
    if !tray::speaks(app) {
        // With no window that answers, it closes as if it had failed: the agents go on.
        exit(app);
    } else if engine(app).is_some_and(|e| e.active() > 0) {
        window::bring_to_front(app);
        let _ = app.emit("cue", Cue::Leaving);
    } else {
        stop_and_exit(app);
    }
}

fn exit(app: &AppHandle) {
    window::remember_place(app);
    update::install_on_close(app, update::Back::No);
    app.exit(0);
}
