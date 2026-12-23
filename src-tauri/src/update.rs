//! New versions of Lacrax: looks for one in GitHub Releases, brings it here and installs it.

use crate::{
    Res,
    engine::Engine,
    problem::{Problem, Reason},
    window,
};
use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex, MutexGuard};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_updater::{Error, Update, UpdaterExt};

/// The version found and, once it is here and its signature is good, its installer.
#[derive(Default)]
pub struct FoundUpdate(Mutex<Found>);

#[derive(Default)]
struct Found {
    update: Option<Update>,
    installer: Option<Vec<u8>>,
}

impl FoundUpdate {
    fn lock(&self) -> MutexGuard<'_, Found> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
}

/// What a version brings: for the first time it opens.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct News {
    pub version: String,
    /// The Highlights of its release, in English.
    pub notes: String,
}

impl News {
    /// Only for the version that is running: the installer may have failed.
    pub fn of(self, running: &str) -> Option<Self> {
        (self.version == running).then_some(self)
    }
}

/// The number of the newer version, if there is one.
pub async fn check(app: &AppHandle, found: &FoundUpdate) -> Res<Option<String>> {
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
pub async fn download(found: &FoundUpdate) -> Res<()> {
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
pub fn install(app: &AppHandle, found: &FoundUpdate, task: String, reopen: bool) -> Res<()> {
    let (update, bytes) = {
        let f = found.lock();
        let update = f.update.clone().ok_or(Reason::UpdateGone)?;
        (update, f.installer.clone().ok_or(Reason::UpdateGone)?)
    };
    if let Some(engine) = app.try_state::<Arc<Engine>>() {
        let notes = update.body.clone().unwrap_or_default();
        let news = News { version: update.version.clone(), notes };
        let db = engine.db();
        db.set_data("news", &news)?;
        db.set_data("reopen", &task)?;
    }
    window::remember_place(app);
    update.restart_after_install(reopen).install(bytes).map_err(|e| explain(&e))
}

/// The one that is ready goes in as Lacrax closes: the next time it opens already new.
pub fn install_on_close(app: &AppHandle) {
    let wanted = app.try_state::<Arc<Engine>>().is_some_and(|e| e.db().settings().check_updates);
    let found: State<FoundUpdate> = app.state();
    if wanted && found.lock().installer.is_some() {
        // If it cannot be, this version goes on working and the next one is asked for again.
        let _ = install(app, &found, String::new(), false);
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
    fn a_wrong_signature_never_reads_as_a_bad_connection() {
        let mismatch =
            Error::SignedVersionMismatch { signed: "0.1.0".into(), announced: "0.2.0".into() };
        for e in [mismatch, Error::MissingSignedVersion] {
            assert_eq!(explain(&e).reason, Reason::UpdateUnsigned, "{e}");
        }
        assert_eq!(explain(&Error::Network("404".into())).reason, Reason::UpdateOffline);
    }

    #[test]
    fn the_news_are_only_those_of_the_version_that_runs() {
        let news = News { version: "0.2.0".into(), notes: "New".into() };
        assert_eq!(news.clone().of("0.2.0"), Some(news.clone()));
        assert_eq!(news.of("0.1.0"), None, "it was not installed in the end");
    }
}
