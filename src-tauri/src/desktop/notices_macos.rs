//! What a Mac shows outside the window: nothing yet. The icon of the menu bar says who waits.

use std::{convert::Infallible, path::Path};

pub fn introduce(_id: &str, _program: &Path, _home: &Path) {}

pub fn show(
    _id: &str,
    _words: [&str; 4],
    _on_click: impl Fn() + Send + Sync + 'static,
) -> Result<(), Infallible> {
    Ok(())
}

pub fn remove(_id: &str, _task: &str) {}
