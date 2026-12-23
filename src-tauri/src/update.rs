//! New versions of Lacrax: looks for one in GitHub Releases and installs it when asked.

use crate::{
    Res,
    problem::{Problem, Reason},
};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter};
use tauri_plugin_updater::{Error, Update, UpdaterExt};

/// The version found, until the person asks for it.
#[derive(Default)]
pub struct FoundUpdate(Mutex<Option<Update>>);

impl FoundUpdate {
    fn replace(&self, update: Option<Update>) {
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = update;
    }
    fn get(&self) -> Option<Update> {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }
}

/// The number of the newer version, if there is one.
pub async fn check(app: &AppHandle, found: &FoundUpdate) -> Res<Option<String>> {
    let updater = app.updater().map_err(|e| Reason::UpdateUnknown.with(e))?;
    let update = updater.check().await.map_err(|e| Reason::UpdateUnknown.with(e))?;
    let version = update.as_ref().map(|u| u.version.clone());
    found.replace(update);
    Ok(version)
}

/// Downloads it, checks its signature and closes Lacrax: the installer opens it again.
pub async fn install(app: &AppHandle, found: &FoundUpdate) -> Res<()> {
    let update = found.get().ok_or(Reason::UpdateGone)?;
    let (mut read, mut shown) = (0, 0);
    let on_chunk = |n: usize, total: Option<u64>| {
        read += n as u64;
        let percent = total.filter(|t| *t > 0).map_or(0, |t| (read * 100 / t).min(100));
        if percent != shown {
            shown = percent;
            let _ = app.emit("update-progress", percent);
        }
    };
    let bytes = update.download(on_chunk, || {}).await.map_err(|e| explain(&e))?;
    update.install(bytes).map_err(|e| explain(&e))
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
}
