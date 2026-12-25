//! Whose account an AI works with, its models and what is left of the plan.

use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Account {
    pub signed_in: bool,
    pub email: String,
    /// "Max", "Team"... Empty when it pays by use.
    pub plan: String,
    pub models: Vec<Model>,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Model {
    /// What it is asked for by: "opus".
    pub id: String,
    pub name: String,
    /// What its AI says of it, in English.
    pub note: String,
    pub efforts: Vec<String>,
    /// The one it works with when nobody chooses. Empty: it takes none, or nobody knows.
    #[serde(default)]
    pub default_effort: String,
}

/// One of the windows of the plan.
#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Limit {
    /// "session", "weekly_all" or whatever an AI adds.
    pub kind: String,
    /// When it is only of one model, which.
    pub scope: String,
    /// From 0 to 100.
    pub used: f64,
    /// In milliseconds, or 0 if it was not said.
    pub resets_at: i64,
    /// How many days it lasts, when neither its kind nor its name say it.
    #[serde(default)]
    pub days: u32,
}

impl Limit {
    pub fn new(kind: &str, used: f64, resets_at: i64) -> Self {
        Self { kind: kind.into(), used, resets_at, ..Default::default() }
    }
}

/// An answer of a task tells some of the windows: the rest stay as they were.
pub fn merge_limits(known: Vec<Limit>, fresh: Vec<Limit>) -> Vec<Limit> {
    let is_old = |l: &Limit| !fresh.iter().any(|f| f.kind == l.kind && f.scope == l.scope);
    let rest: Vec<_> = known.into_iter().filter(is_old).collect();
    fresh.into_iter().chain(rest).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_answer_of_a_task_only_changes_the_windows_it_tells() {
        let known = vec![Limit::new("session", 1.0, 1), Limit::new("weekly_scoped", 2.0, 2)];
        let after = merge_limits(known, vec![Limit::new("session", 9.0, 3)]);
        assert_eq!(after, [Limit::new("session", 9.0, 3), Limit::new("weekly_scoped", 2.0, 2)]);
    }
}
