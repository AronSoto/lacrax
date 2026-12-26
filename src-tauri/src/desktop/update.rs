//! New versions of Lacrax: looks for one in GitHub Releases, brings it here and installs it.

use super::window;
use crate::{
    common::{Problem, Reason, Res, lock, now},
    db::Key,
    engine::{Engine, News},
};
use std::sync::{Arc, Mutex, MutexGuard};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_updater::{Error, Update, UpdaterExt};

/// How Lacrax is after a new version goes in.
#[derive(Clone, Copy, PartialEq)]
pub(crate) enum Back {
    /// Closed: the person was leaving.
    No,
    Open,
    /// Next to the clock, with its window closed as it was.
    Hidden,
}

/// Longer than any installation, and shorter than it takes to miss the window.
const RIGHT_AFTER: i64 = 2 * 60 * 1000;

/// The version found and, once it is here and its signature is good, its installer.
#[derive(Default)]
pub(crate) struct FoundUpdate(Mutex<Found>);

#[derive(Default)]
struct Found {
    update: Option<Update>,
    installer: Option<Vec<u8>>,
}

impl FoundUpdate {
    fn lock(&self) -> MutexGuard<'_, Found> {
        lock(&self.0)
    }
}

/// The number of the newer version, if there is one.
pub(crate) async fn check(app: &AppHandle, found: &FoundUpdate) -> Res<Option<String>> {
    let updater = app.updater().map_err(|e| Reason::UpdateUnknown.with(e))?;
    let update = updater.check().await.map_err(|e| Reason::UpdateUnknown.with(e))?;
    let version = update.as_ref().map(|u| u.version.clone());
    let mut f = found.lock();
    if f.update.as_ref().map(|u| &u.version) != version.as_ref() {
        f.installer = None;
    }
    f.update = update;
    Ok(version)
}

/// Brings the installer while the person works. Its signature is checked here.
pub(crate) async fn download(found: &FoundUpdate) -> Res<()> {
    let update = {
        let f = found.lock();
        if f.installer.is_some() {
            return Ok(());
        }
        f.update.clone().ok_or(Reason::UpdateGone)?
    };
    let bytes = update.download(|_, _| {}, || {}).await.map_err(|e| explain(&e))?;
    let mut f = found.lock();
    // Another version may have been found meanwhile.
    if f.update.as_ref().is_some_and(|u| u.version == update.version) {
        f.installer = Some(bytes);
    }
    Ok(())
}

/// Closes Lacrax and installs with no window of its own. Returns only if it could not.
pub(crate) fn install(app: &AppHandle, found: &FoundUpdate, task: String, back: Back) -> Res<()> {
    let (update, bytes) = {
        let f = found.lock();
        let update = f.update.clone().ok_or(Reason::UpdateGone)?;
        (update, f.installer.clone().ok_or(Reason::UpdateGone)?)
    };
    if let Some(engine) = app.try_state::<Arc<Engine>>() {
        let notes = update.body.clone().unwrap_or_default();
        let news = News { version: update.version.clone(), notes };
        let db = engine.db();
        db.set_data(Key::News, &news)?;
        db.set_data(Key::Reopen, &task)?;
        let hidden = (back == Back::Hidden).then(|| (&update.version, now()));
        db.set_data(Key::Hidden, &hidden)?;
    }
    window::remember_place(app);
    update.restart_after_install(back != Back::No).install(bytes).map_err(|e| explain(&e))
}

/// Lacrax starts because its new version went in with the window closed: it stays closed.
pub(crate) fn is_back_hidden(engine: &Engine) -> bool {
    let db = engine.db();
    let left: Option<(String, i64)> = db.data(Key::Hidden);
    // Only this once: whoever opens it later wants to see it.
    let _ = db.set_data(Key::Hidden, &());
    left.is_some_and(|(version, at)| went_in(&version, now() - at))
}

fn went_in(version: &str, ago: i64) -> bool {
    version == env!("CARGO_PKG_VERSION") && (0..RIGHT_AFTER).contains(&ago)
}

/// The one that is ready goes in as the window closes. Returns only if nothing went in.
pub(crate) fn install_on_close(app: &AppHandle, back: Back) {
    let wanted = app.try_state::<Arc<Engine>>().is_some_and(|e| e.db().settings().check_updates);
    let found: State<FoundUpdate> = app.state();
    if wanted && found.lock().installer.is_some() {
        // If it cannot be, this version goes on working and the next one is asked for again.
        let _ = install(app, &found, String::new(), back);
    }
}

fn explain(e: &Error) -> Problem {
    let reason = match e {
        Error::Network(_) | Error::Reqwest(_) => Reason::UpdateOffline,
        Error::Minisign(_)
        | Error::Base64(_)
        | Error::SignatureUtf8(_)
        | Error::SignedVersionMismatch { .. }
        | Error::MissingSignedVersion => Reason::UpdateUnsigned,
        _ => Reason::UpdateFailed,
    };
    reason.with(e)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_comes_back_hidden_only_from_the_update_that_left_it_so() {
        let running = env!("CARGO_PKG_VERSION");
        assert!(went_in(running, 7_000));
        assert!(!went_in("99.0.0", 7_000), "it was not installed in the end");
        assert!(!went_in(running, RIGHT_AFTER), "it is the person who opens it");
        assert!(!went_in(running, -1));
    }

    #[test]
    fn a_wrong_signature_never_reads_as_a_bad_connection() {
        let mismatch =
            Error::SignedVersionMismatch { signed: "0.1.0".into(), announced: "0.2.0".into() };
        for e in [mismatch, Error::MissingSignedVersion] {
            assert_eq!(explain(&e).reason, Reason::UpdateUnsigned, "{e}");
        }
        assert_eq!(explain(&Error::Network("404".into())).reason, Reason::UpdateOffline);
    }
}
