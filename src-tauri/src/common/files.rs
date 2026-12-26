//! Files that somebody else may be reading.

use super::{Reason, Res};
use std::{fs, path::Path};

/// All of it or nothing: whoever reads it never finds it half written.
pub(crate) fn write_whole(path: &Path, text: &[u8]) -> Res<()> {
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, text)
        .and_then(|_| fs::rename(&tmp, path))
        .map_err(|e| Reason::FileNotSaved.with(format!("{}: {e}", path.display())))
}
