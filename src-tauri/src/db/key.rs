//! What the history keeps by its name, besides its tables.

use super::{Db, Settings, db_error};
use crate::{
    ai::Ai,
    common::{Reason, Res},
};
use serde::{Serialize, de::DeserializeOwned};

#[derive(Clone, Copy, Debug)]
pub enum Key {
    Settings,
    /// Where the person left the window.
    Window,
    /// What a version brings, until the person has seen it.
    News,
    /// The task that was open when an update closed the window.
    Reopen,
    /// The version that went in with the window closed, and when.
    Hidden,
    /// The person was told that closing the window does not close Lacrax.
    ToldItStays,
    /// As each AI last said it.
    Account(Ai),
    Limits(Ai),
    Session(Ai),
}

impl Key {
    /// As it is written there. Claude, which was alone, has the plain names.
    fn name(self) -> &'static str {
        match self {
            Self::Settings => "settings",
            Self::Window => "window",
            Self::News => "news",
            Self::Reopen => "reopen",
            Self::Hidden => "hidden",
            Self::ToldItStays => "told-it-stays",
            Self::Account(Ai::Claude) => "account",
            Self::Limits(Ai::Claude) => "limits",
            Self::Session(Ai::Claude) => "session",
            Self::Account(Ai::Codex) => "codex_account",
            Self::Limits(Ai::Codex) => "codex_limits",
            Self::Session(Ai::Codex) => "codex_session",
        }
    }
}

impl Db {
    pub fn data<T: DeserializeOwned>(&self, key: Key) -> Option<T> {
        let t: String = self
            .0
            .query_row("select value from data where name = ?1", [key.name()], |r| r.get(0))
            .ok()?;
        serde_json::from_str(&t).ok()
    }

    pub fn set_data(&self, key: Key, value: &impl Serialize) -> Res<()> {
        let t = serde_json::to_string(value).map_err(|x| Reason::HistoryError.with(x))?;
        self.0
            .execute("insert or replace into data values (?1, ?2)", [key.name(), &t])
            .map_err(db_error)
            .map(drop)
    }

    pub fn settings(&self) -> Settings {
        self.data(Key::Settings).unwrap_or_default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_was_kept_before_is_found_by_the_same_name() {
        let own = [Key::Settings, Key::Window, Key::News, Key::Reopen, Key::Hidden];
        let of = |ai| [Key::Account(ai), Key::Limits(ai), Key::Session(ai)];
        let all = own.into_iter().chain([Key::ToldItStays]).chain(Ai::ALL.into_iter().flat_map(of));
        let names: Vec<_> = all.map(Key::name).collect();
        let expected = "settings window news reopen hidden told-it-stays account limits session \
                        codex_account codex_limits codex_session";
        assert_eq!(names.join(" "), expected);
    }
}
