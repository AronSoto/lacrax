//! The only place that knows Claude Code: how it is launched and what its events mean.

mod account;
mod cli;
mod events;
pub mod permissions;
mod pieces;
pub mod plugin;

pub use account::*;
pub use cli::*;
pub(crate) use events::on_event;
pub use pieces::*;
