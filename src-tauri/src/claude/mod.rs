//! The only place that knows Claude Code: how it is launched and what its events mean.

mod account;
mod cli;
mod control;
mod events;
pub mod permissions;
mod pieces;
pub mod plugin;
mod title;
pub mod told;

pub use account::*;
pub use cli::*;
pub(crate) use events::{is_about, on_event};
pub use pieces::*;
pub use title::title;
