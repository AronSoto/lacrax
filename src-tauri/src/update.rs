//! New versions of Lacrax: looks for one in GitHub Releases and installs it when asked.

use crate::Res;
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
    let updater = app.updater().map_err(|e| e.to_string())?;
    let update = updater.check().await.map_err(|e| e.to_string())?;
    let version = update.as_ref().map(|u| u.version.clone());
    found.replace(update);
    Ok(version)
}

/// Downloads it, checks its signature and closes Lacrax: the installer opens it again.
pub async fn install(app: &AppHandle, found: &FoundUpdate) -> Res<()> {
    let update = found.get().ok_or("Esa versión ya no está disponible. Vuelve a abrir Lacrax.")?;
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

fn explain(e: &Error) -> String {
    match e {
        Error::Network(_) | Error::Reqwest(_) => {
            "No se pudo descargar. Revisa tu conexión y vuelve a intentarlo.".into()
        }
        Error::Minisign(_)
        | Error::Base64(_)
        | Error::SignatureUtf8(_)
        | Error::SignedVersionMismatch { .. }
        | Error::MissingSignedVersion => {
            "La descarga no lleva la firma de Lacrax, así que no se instaló nada.".into()
        }
        e => format!("No se pudo instalar: {e}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_wrong_signature_never_reads_as_a_bad_connection() {
        let mismatch =
            Error::SignedVersionMismatch { signed: "0.1.0".into(), announced: "0.2.0".into() };
        for e in [mismatch, Error::MissingSignedVersion] {
            assert!(explain(&e).contains("no se instaló nada"), "{e}");
        }
        assert!(explain(&Error::Network("404".into())).contains("conexión"));
    }
}
