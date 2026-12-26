//! With whose account each AI works, and what is left of its plan.

use super::Engine;
use crate::{
    ai::{self, Account, Ai, Finish, Limit},
    common::{Res, now},
    db::Key,
};
use serde::{Deserialize, Serialize};

/// As each AI last said it.
#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct AiAccount {
    pub ai: Ai,
    pub account: Option<Account>,
    pub limits: Vec<Limit>,
}

/// Whether an AI lets anything through, as its tasks found out.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Session {
    #[default]
    Open,
    Ended,
    /// The person went to sign in: an account with no plan has no other way to prove it.
    Opening,
}

impl Engine {
    /// Asks an AI for the account, its models and what is left of the plan.
    pub fn refresh_account(&self, ai: Ai) -> Res<()> {
        let (mut account, limits) = ai.account(&self.program(ai)?, &self.home)?;
        let is_back = {
            let db = self.db();
            let session: Session = db.data(Key::Session(ai)).unwrap_or_default();
            // One that ended still says whose it is. What is used of its plan proves it is back.
            account.signed_in &= session != Session::Ended || !limits.is_empty();
            let is_back = session != Session::Open && account.signed_in;
            if is_back {
                db.set_data(Key::Session(ai), &Session::Open)?;
            }
            db.set_data(Key::Account(ai), &account)?;
            db.set_data(Key::Limits(ai), &limits)?;
            is_back
        };
        self.account_changed();
        if is_back {
            self.retry_signed_out(ai);
        }
        Ok(())
    }

    pub fn update_program(&self, ai: Ai) -> Res<()> {
        ai.update(&self.program(ai)?, &self.home)
    }

    /// Its program does it, in a window of its own: Lacrax finds out when the person comes back.
    pub fn sign_in(&self, ai: Ai) -> Res<()> {
        ai.sign_in(&self.program(ai)?)?;
        let db = self.db();
        if db.data(Key::Session(ai)) == Some(Session::Ended) {
            db.set_data(Key::Session(ai), &Session::Opening)?;
        }
        Ok(())
    }

    /// Asked for its account, one without a session still says whose it is: here is where it shows.
    pub(super) fn learn_session(&self, ai: Ai, f: &Finish) -> Res<()> {
        let is_out = f.reason == Some(ai.signed_out());
        // Another failure says nothing of the session.
        if f.error && !is_out {
            return Ok(());
        }
        let db = self.db();
        if is_out || db.data(Key::Session(ai)) != Some(Session::Open) {
            db.set_data(Key::Session(ai), &if is_out { Session::Ended } else { Session::Open })?;
        }
        let account: Option<Account> = db.data(Key::Account(ai));
        if let Some(account) = account.filter(|a| a.signed_in == is_out) {
            db.set_data(Key::Account(ai), &Account { signed_in: !is_out, ..account })?;
            drop(db);
            self.account_changed();
        }
        Ok(())
    }

    pub(super) fn learn_limits(&self, ai: Ai, fresh: Vec<Limit>) -> Res<()> {
        if fresh.is_empty() {
            return Ok(());
        }
        let db = self.db();
        let known: Vec<Limit> = db.data(Key::Limits(ai)).unwrap_or_default();
        let limits = ai::merge_limits(known.clone(), fresh);
        if limits != known {
            db.set_data(Key::Limits(ai), &limits)?;
            drop(db);
            self.account_changed();
        }
        Ok(())
    }

    /// The window that ran out. If its AI only says that there is no more, its figures know.
    pub(super) fn spent(&self, ai: Ai, said: Limit) -> Res<Limit> {
        let known: Vec<Limit> = self.db().data(Key::Limits(ai)).unwrap_or_default();
        let fullest = known.into_iter().filter(|l| l.used >= 99.0 && l.resets_at > now());
        let limit = match said.resets_at {
            // Until all of them are back, there is nothing to work with.
            0 => fullest.max_by_key(|l| l.resets_at).unwrap_or(said),
            _ => said,
        };
        if !limit.kind.is_empty() {
            self.learn_limits(ai, vec![Limit { used: 100.0, ..limit.clone() }])?;
        }
        Ok(limit)
    }
}
