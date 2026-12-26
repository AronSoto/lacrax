//! The window, and what Lacrax does with the system: notices, the icon next to the clock, updates.

pub(crate) mod closing;
pub(crate) mod commands;
#[cfg(test)]
mod contract;
mod diagnosis;
#[cfg(windows)]
mod hidden_icons;
pub(crate) mod menu;
#[cfg_attr(target_os = "linux", path = "notices_linux.rs")]
#[cfg_attr(target_os = "macos", path = "notices_macos.rs")]
pub(crate) mod notices;
pub(crate) mod tray;
pub(crate) mod update;
pub(crate) mod window;

use serde::Serialize;

/// An agent can write anything: here it is only text, and what XML does not allow is left out.
#[cfg(not(target_os = "macos"))]
fn escape(text: &str) -> String {
    text.chars()
        .filter(|c| !c.is_control() && !matches!(c, '\u{fffe}' | '\u{ffff}'))
        .map(|c| match c {
            '&' => "&amp;".into(),
            '<' => "&lt;".into(),
            '>' => "&gt;".into(),
            c => c.to_string(),
        })
        .collect()
}

/// What only the window can do, because it has the words or knows what is open. Its event is "cue".
#[derive(Serialize, Clone, Copy, Debug)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub(crate) enum Cue {
    /// The person pressed the icon next to the clock.
    Open,
    NewTask,
    /// The accounts, with what is used of each plan.
    Ais,
    /// Restart with the version that is ready.
    Update,
    /// The person wants to quit, with agents at work: they stop, and it is asked first.
    Leaving,
    /// The first time the window closes and Lacrax does not.
    Stays,
}
