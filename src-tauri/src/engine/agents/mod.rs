//! The agents of the person: an AI puts them together by talking, and the person says yes or no.

use super::{
    Engine,
    turns::{self, first_line},
};
use crate::{
    ai::{self, Ai},
    claude::{plugin, plugin::Files},
    common::{Reason, Res},
    db::{Agent, Proposal},
};
use serde::Deserialize;
use std::path::PathBuf;
use uuid::Uuid;

mod builder;
mod crew;
mod draft;
mod given;
mod made;
mod manage;
mod page;

pub(super) use builder::Builder;
pub use made::{Made, Stage};
pub use page::{AgentPage, FileEdit, Suggestion, Talk};

/// How the person wants it from the start. What is blank is up to its AI.
#[derive(Deserialize, Clone, Debug, Default)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(default)]
pub struct NewAgent {
    pub name: String,
    pub job: String,
    pub face: String,
    /// The one that will do its tasks. Who builds it is chosen apart.
    pub ai: Ai,
    pub model: String,
    pub effort: String,
    pub permissions: String,
}

/// The files that would be there with a proposal applied.
fn with(files: &Files, proposal: Option<&Proposal>) -> Files {
    let mut files = files.clone();
    for (path, text) in proposal.into_iter().flat_map(|p| &p.files) {
        match text {
            Some(text) => files.insert(path.clone(), text.clone()),
            None => files.remove(path),
        };
    }
    files
}

const LONGEST: usize = 40;

fn or<'a>(new: &'a str, old: &'a str) -> &'a str {
    if new.trim().is_empty() { old } else { new.trim() }
}

fn new_agent(own: &NewAgent) -> Res<Agent> {
    let id = Uuid::new_v4().to_string();
    let (name, job) = (first_line(&own.name, LONGEST), first_line(&own.job, LONGEST));
    Ok(Agent {
        is_named: !name.is_empty() || !job.is_empty(),
        name,
        job,
        face: ai::truncate_text(or(&own.face, &id), 200),
        id,
        ai: own.ai,
        model: own.model.clone(),
        effort: own.effort.clone(),
        permissions: turns::valid_mode(or(&own.permissions, "default"))?.into(),
        is_draft: true,
        ..Default::default()
    })
}

impl Engine {
    fn agent_folder(&self, id: &str) -> PathBuf {
        self.home.join("agents").join(id)
    }

    fn live_agent(&self, id: &str) -> Res<Agent> {
        let agent = self.db().agent(id)?.filter(|a| !a.is_gone);
        agent.ok_or(Reason::AgentMissing.into())
    }

    /// One that no AI is writing right now.
    fn idle_agent(&self, id: &str) -> Res<Agent> {
        let agent = self.live_agent(id)?;
        if agent.builder.is_some() { Err(Reason::AgentBusy.into()) } else { Ok(agent) }
    }

    /// Its files as they are on disk, where the person can change them by hand.
    fn files_of(&self, a: &Agent) -> Res<Files> {
        if a.is_draft {
            return Ok(Files::new());
        }
        let folder = self.agent_folder(&a.id);
        plugin::recover(&folder);
        plugin::load(&folder)
    }
}
