//! What a Mac shows outside the window: nothing yet. The icon of the menu bar says who waits.

use std::path::Path;

pub(crate) fn introduce(_id: &str, _program: &Path, _home: &Path) {}

pub(crate) fn show(
    _id: &str,
    _words: [&str; 4],
    _on_click: impl Fn() + Send + Sync + 'static,
) -> Result<(), String> {
    Ok(())
}

pub(crate) fn remove(_id: &str, _task: &str) {}
