//! Who does a task, and what it is told: its agent goes on as it was when the task was asked.

use crate::{
    ai::{CHAT, RULES},
    claude::{plugin, plugin::Files},
    common::{Reason, Res},
    db::Task,
    engine::{Engine, Prompt, turns},
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::path::PathBuf;

/// An agent as it was when a task was asked of it. What changes later is for the next ones.
#[derive(Serialize, Deserialize)]
struct Crew {
    name: String,
    about: String,
    files: Files,
}

impl Engine {
    /// The agent of a task, next to its copy and with the same life.
    pub(crate) fn crew_folder(&self, task: &str) -> PathBuf {
        self.home.join("crew").join(task)
    }

    /// The agent that a new task asks for, as it is right now. Empty when it asks for none.
    pub(crate) fn plugin_for(&self, p: &Prompt) -> Res<String> {
        if p.agent.is_empty() {
            return Ok(String::new());
        }
        let agent = self.live_agent(&p.agent)?;
        if agent.is_draft {
            return Err(Reason::AgentDraft.into());
        }
        let files = self.files_of(&agent)?;
        plugin::check(&files)?;
        if plugin::acts_alone(&files) != agent.approved {
            return Err(Reason::AgentChanged.into());
        }
        let crew = Crew {
            name: agent.name,
            about: agent.about,
            files: plugin::without(&files, &agent.hooks_off),
        };
        Ok(json!(crew).to_string())
    }

    /// What it is told and the folder of its agent: new each turn, whatever it did to it.
    pub(crate) fn crew_of(&self, t: &Task) -> Res<(String, Option<PathBuf>)> {
        let general = if t.is_chat() { CHAT } else { RULES };
        if t.agent.is_empty() {
            return Ok((general.into(), None));
        }
        let plugin = self.db().plugin_of(&t.id)?;
        let crew: Crew = serde_json::from_str(&plugin).map_err(|e| Reason::AgentMissing.with(e))?;
        let folder = self.crew_folder(&t.id);
        plugin::save(&folder, &crew.files, &turns::slug(&crew.name), &crew.about)?;
        let how = crew.files.get(plugin::INSTRUCTIONS).map(String::as_str).unwrap_or_default();
        let name = &crew.name;
        let plugin = plugin::name_of(&turns::slug(name));
        let own =
            crew.files.keys().filter_map(|p| p.strip_prefix("skills/")?.strip_suffix("/SKILL.md"));
        let own: Vec<_> = own.collect();
        let place = folder.join("skills").to_string_lossy().replace('\\', "/");
        let skills =
            if own.is_empty() { String::new() } else { t.ai.about_skills(&plugin, &own, &place) };
        let rules = format!(
            "{general}\n\nYou are {name}, an agent that this person put together.{skills} This is how \
             you work, unless it goes against what is said above:\n\n{how}"
        );
        Ok((rules, Some(folder)))
    }
}
