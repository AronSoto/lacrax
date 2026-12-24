//! The window, and what Lacrax does with Windows: notices, the icon next to the clock and updates.

pub mod closing;
pub mod commands;
#[cfg(test)]
mod contract;
mod diagnosis;
pub mod notices;
pub mod tray;
pub mod update;
pub mod window;

use serde::Serialize;

/// What only the window can do, because it has the words or knows what is open. Its event is "cue".
#[derive(Serialize, Clone, Copy, Debug)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum Cue {
    /// The person pressed the icon next to the clock.
    Open,
    NewTask,
    /// Restart with the version that is ready.
    Update,
    /// The person wants to quit, with agents at work: they stop, and it is asked first.
    Leaving,
    /// The first time the window closes and Lacrax does not.
    Stays,
}
