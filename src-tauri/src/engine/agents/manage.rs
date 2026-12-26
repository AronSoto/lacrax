//! What the person does with an agent: says yes or no to it, changes it, copies it or deletes it.

use super::{LONGEST, NewAgent, clean, new_agent, or, with};
use crate::{
    ai::{self, Ai},
    claude::plugin,
    common::{Reason, Res, now},
    db::{Agent, Proposal},
    engine::{Engine, Event, chats::throw, turns},
};
use std::{
    fs,
    path::{Path, PathBuf},
};
use uuid::Uuid;

impl Engine {
    /// A yes is only for what the person has in front: `seen` is what acts by itself in it.
    pub fn approve_agent(&self, id: &str, proposal: &str, seen: &str) -> Res<()> {
        let _step = self.lock_step();
        let mut agent = self.live_agent(id)?;
        let pending = agent.proposal.take();
        if agent.builder.is_some() || pending.as_ref().map_or("", |p| &p.id) != proposal {
            return Err(Reason::RequestGone.into());
        }
        if agent.is_draft && pending.is_none() {
            return Err(Reason::AgentDraft.into());
        }
        let files = with(&self.files_of(&agent)?, pending.as_ref());
        plugin::check(&files)?;
        agent.approved = plugin::acts_alone(&files);
        if agent.approved != seen {
            return Err(Reason::AgentChanged.into());
        }
        if let Some(p) = &pending {
            let [name, job, about] = agent.after(p).map(str::to_owned);
            (agent.name, agent.job, agent.about) = (name, job, about);
            let folder = self.agent_folder(id);
            plugin::save(&folder, &files, &turns::slug(&agent.name), &agent.about)?;
        }
        self.db().approve_agent(&agent)?;
        (self.notify)(Event::Tasks);
        Ok(())
    }

    /// Leaves it as it was. One that was only a proposal goes away.
    pub fn discard_proposal(&self, id: &str) -> Res<()> {
        let _step = self.lock_step();
        let agent = self.live_agent(id)?;
        if agent.builder.is_some() {
            return Err(Reason::AgentBusy.into());
        }
        if agent.is_draft {
            self.forget_draft(id)?;
        } else {
            self.db().set_proposal(id, &None, &None)?;
        }
        (self.notify)(Event::Tasks);
        Ok(())
    }

    /// Its tasks go on as they were: each one has its own copy of it.
    pub fn delete_agent(&self, id: &str) -> Res<()> {
        self.stop_agent(id)?;
        let _step = self.lock_step();
        let agent = self.live_agent(id)?;
        if agent.is_draft {
            self.forget_draft(id)?;
        } else {
            self.forget_given(id)?;
            self.db().set_agent_gone(id)?;
            // Something that has it open does not bring it back: nobody can choose it.
            let _ = fs::remove_dir_all(self.agent_folder(id));
        }
        (self.notify)(Event::Tasks);
        Ok(())
    }

    /// Another one like it. What acts by itself in it is approved only if it was in the first.
    pub fn duplicate_agent(&self, id: &str) -> Res<String> {
        let _step = self.lock_step();
        let agent = self.live_agent(id)?;
        if agent.is_draft {
            return Err(Reason::AgentDraft.into());
        }
        let files = self.files_of(&agent)?;
        plugin::check(&files)?;
        let name = next_name(&agent.name, &self.db().agents()?);
        let copy = Uuid::new_v4().to_string();
        // First its files: without them there would be an agent with nothing in it.
        let folder = self.agent_folder(&copy);
        plugin::save(&folder, &files, &turns::slug(&name), &agent.about)?;
        self.db().duplicate_agent(id, &copy, &name).inspect_err(|_| {
            let _ = fs::remove_dir_all(&folder);
        })?;
        (self.notify)(Event::Tasks);
        Ok(copy)
    }

    /// How the person sees it: what it is called, what it is for and its face.
    pub fn set_agent_look(&self, id: &str, name: &str, job: &str, face: &str) -> Res<()> {
        let _step = self.lock_step();
        let mut agent = self.live_agent(id)?;
        let before = (agent.name.clone(), agent.job.clone());
        (agent.name, agent.job) = (clean(or(name, &before.0), LONGEST), clean(job, LONGEST));
        agent.face = ai::truncate_text(or(face, &agent.face), 200);
        agent.is_named |= before != (agent.name.clone(), agent.job.clone());
        if !agent.is_draft && before.0 != agent.name {
            // Its skills are called after it.
            let files = self.files_of(&agent)?;
            plugin::save(&self.agent_folder(id), &files, &turns::slug(&agent.name), &agent.about)?;
        }
        self.db().set_agent_look(&agent)?;
        (self.notify)(Event::Tasks);
        Ok(())
    }

    /// With which AI and model it works, how hard it tries and what it can do on its own.
    pub fn set_agent_options(
        &self,
        id: &str,
        ai: Ai,
        model: &str,
        effort: &str,
        how: &str,
    ) -> Res<()> {
        let _step = self.lock_step();
        self.live_agent(id)?;
        self.db().set_agent_options(id, ai, model, effort, turns::valid_mode(how)?)?;
        (self.notify)(Event::Tasks);
        Ok(())
    }

    pub fn turn_hook(&self, id: &str, hook: &str, is_on: bool) -> Res<()> {
        let _step = self.lock_step();
        let mut off = self.live_agent(id)?.hooks_off;
        off.retain(|h| h != hook);
        if !is_on {
            off.push(hook.into());
        }
        self.db().set_hooks_off(id, &off)?;
        (self.notify)(Event::Tasks);
        Ok(())
    }

    /// A plugin that is already in a folder of the person, to look at it before saying yes.
    pub fn bring_agent(&self, folder: &Path) -> Res<String> {
        let mut files = plugin::load(folder)?;
        let (name, about) = plugin::manifest(folder);
        // A plugin has no instructions of its own: what it says of itself is a start.
        files.entry(plugin::INSTRUCTIONS.into()).or_insert_with(|| about.clone());
        plugin::check(&files)?;
        let name = if name.is_empty() {
            folder.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
        } else {
            name
        };
        let is_here = |ai: &Ai| self.program(*ai).is_ok();
        let ai = Ai::ALL.into_iter().find(is_here).unwrap_or_default();
        let agent = new_agent(&NewAgent { ai, ..Default::default() })?;
        let proposal = Proposal {
            id: Uuid::new_v4().to_string(),
            name: ai::truncate_text(&name, 40),
            job: String::new(),
            about: ai::truncate_text(&about, 300),
            files: files.into_iter().map(|(path, text)| (path, Some(text))).collect(),
        };
        {
            let db = self.db();
            db.create_agent(&agent, now())?;
            db.set_proposal(&agent.id, &Some(proposal), &None)?;
        }
        (self.notify)(Event::Tasks);
        Ok(agent.id)
    }

    /// Where a file of it is, for the person to change it by hand.
    pub fn agent_file(&self, id: &str, file: &str) -> Res<PathBuf> {
        let agent = self.live_agent(id)?;
        if !self.files_of(&agent)?.contains_key(file) {
            return Err(Reason::FileUnreadable.with(file));
        }
        Ok(self.agent_folder(id).join(file))
    }

    /// One that nobody created leaves nothing.
    pub(super) fn forget_draft(&self, id: &str) -> Res<()> {
        self.forget_given(id)?;
        self.db().forget_agent(id)
    }

    /// What was given to build it, before its history: if Lacrax closes here, it can go on later.
    fn forget_given(&self, id: &str) -> Res<()> {
        let failed = |e: std::io::Error| Reason::TaskNotDeleted.with(e);
        let gone = self.gone().map_err(failed)?;
        let turns = self.db().agent_turns(id)?;
        for turn in turns {
            throw(self.run(&turn.id).folder(), &gone).map_err(failed)?;
        }
        self.empty(&gone);
        Ok(())
    }
}

/// "Bruno" is followed by "Bruno 2", and that one by "Bruno 3".
fn next_name(name: &str, all: &[Agent]) -> String {
    let is_number = |n: &str| !n.is_empty() && n.chars().all(|c| c.is_ascii_digit());
    let first =
        name.rsplit_once(' ').filter(|(_, n)| is_number(n)).map_or(name, |(first, _)| first);
    // Cut before its number: at the end, the number would be what is lost.
    let first: String = first.chars().take(LONGEST - 4).collect();
    let is_free = |n: &String| !all.iter().any(|a| !a.is_gone && a.name == *n);
    (2..).map(|n| format!("{} {n}", first.trim_end())).find(is_free).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_copy_of_an_agent_has_a_name_of_its_own() {
        let named = |name: &str| Agent { name: name.into(), ..Default::default() };
        let gone = Agent { is_gone: true, ..named("Noa 2") };
        let all = [named("Bruno"), named("Bruno 2"), named("Noa"), gone];
        for (name, next) in
            [("Bruno", "Bruno 3"), ("Bruno 2", "Bruno 3"), ("Noa", "Noa 2"), ("7", "7 2")]
        {
            assert_eq!(next_name(name, &all), next);
        }
        let long = next_name(&"ñ".repeat(LONGEST), &all);
        assert!(long.ends_with(" 2") && long.chars().count() <= LONGEST, "{long}");
    }
}
