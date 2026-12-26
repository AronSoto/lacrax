//! The agents of the person, and what they asked of each one.

use super::{Agent, AgentTurn, Db, Proposal, ai, from_json};
use crate::{
    ai::Ai,
    common::{Problem, Res},
};
use rusqlite::{Params, Row, params};
use serde_json::{Value, json};

const AGENTS: &str = "select id, name, job, about, is_named, face, ai, model, effort, permissions, is_draft, is_gone, is_pinned, approved, hooks_off, proposal, problem, \
(select ai from agent_turns where agent = agents.id and closed = 0 limit 1) as builder from agents";

fn read_agent(r: &Row) -> rusqlite::Result<Agent> {
    let proposal: Option<Proposal> = from_json(r, "proposal")?;
    let problem: Option<Problem> = from_json(r, "problem")?;
    let is_draft: bool = r.get("is_draft")?;
    let builder: Option<String> = r.get("builder")?;
    let builder = builder.map(|ai| Ai::from_text(&ai).unwrap_or_default());
    let mut agent = Agent {
        id: r.get("id")?,
        name: r.get("name")?,
        job: r.get("job")?,
        about: r.get("about")?,
        is_named: r.get("is_named")?,
        face: r.get("face")?,
        ai: ai(r)?,
        model: r.get("model")?,
        effort: r.get("effort")?,
        permissions: r.get("permissions")?,
        is_draft,
        is_gone: r.get("is_gone")?,
        is_waiting: builder.is_none() && (is_draft || proposal.is_some() || problem.is_some()),
        is_pinned: r.get("is_pinned")?,
        builder,
        approved: r.get("approved")?,
        hooks_off: from_json(r, "hooks_off")?,
        proposal,
        problem,
    };
    // Before it is created, it is already called as its AI proposes.
    if let Some(p) = agent.proposal.clone().filter(|_| is_draft) {
        let [name, job, about] = agent.after(&p).map(str::to_owned);
        (agent.name, agent.job, agent.about) = (name, job, about);
    }
    Ok(agent)
}

fn read_agent_turn(r: &Row) -> rusqlite::Result<AgentTurn> {
    Ok(AgentTurn {
        id: r.get("id")?,
        agent: r.get("agent")?,
        ai: ai(r)?,
        instruction: r.get("instruction")?,
        answer: r.get("answer")?,
        pid: r.get("pid")?,
        started_at: r.get::<_, i64>("started_at")? as u64,
        closed: r.get("closed")?,
        asked_at: r.get("asked_at")?,
        images: r.get("images")?,
        attached: from_json(r, "attached")?,
        made: from_json(r, "made")?,
    })
}

impl Db {
    /// Also those that are gone: the tasks they did still have their face.
    pub fn agents(&self) -> Res<Vec<Agent>> {
        self.all(&format!("{AGENTS} order by created_at, rowid"), [], read_agent)
    }

    pub fn agent(&self, id: &str) -> Res<Option<Agent>> {
        self.one(&format!("{AGENTS} where id = ?1"), [id], read_agent)
    }

    pub fn create_agent(&self, a: &Agent, now: i64) -> Res<()> {
        self.change(
            "insert into agents (id, name, job, about, face, ai, model, effort, permissions, is_named, created_at) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
            params![a.id, a.name, a.job, a.about, a.face, a.ai.as_str(), a.model, a.effort, a.permissions, a.is_named, now],
        )
    }

    /// The same agent with another name, next to it: what was said to build it is not copied.
    pub fn duplicate_agent(&self, from: &str, id: &str, name: &str) -> Res<()> {
        self.change(
            "insert into agents (id, name, job, about, face, ai, model, effort, permissions, is_named, is_draft, approved, hooks_off, created_at)
             select ?2, ?3, job, about, face, ai, model, effort, permissions, is_named, 0, approved, hooks_off, created_at from agents where id = ?1",
            [from, id, name],
        )
    }

    /// Only of one that nobody created: no task can name it.
    pub fn forget_agent(&self, id: &str) -> Res<()> {
        self.change("delete from agent_turns where agent = ?1", [id])?;
        self.change("delete from agents where id = ?1 and is_draft = 1", [id])
    }

    /// One that got no answer, once it has been asked for again.
    pub fn forget_agent_turn(&self, id: &str) -> Res<()> {
        self.change("delete from agent_turns where id = ?1", [id])
    }

    pub fn set_agent_gone(&self, id: &str) -> Res<()> {
        self.change(
            "update agents set is_gone = 1, approved = '', proposal = 'null', problem = 'null' where id = ?1",
            [id],
        )
    }

    pub fn set_proposal(
        &self,
        id: &str,
        proposal: &Option<Proposal>,
        problem: &Option<Problem>,
    ) -> Res<()> {
        let (proposal, problem) = (json!(proposal).to_string(), json!(problem).to_string());
        self.change(
            "update agents set proposal = ?2, problem = ?3 where id = ?1",
            [id, &proposal, &problem],
        )
    }

    /// What the person has just said yes to, and what acts by itself in it.
    pub fn approve_agent(&self, a: &Agent) -> Res<()> {
        self.change(
            "update agents set name = ?2, job = ?3, about = ?4, approved = ?5, is_draft = 0, proposal = 'null', problem = 'null' where id = ?1",
            params![a.id, a.name, a.job, a.about, a.approved],
        )
    }

    pub fn set_agent_options(
        &self,
        id: &str,
        ai: Ai,
        model: &str,
        effort: &str,
        how: &str,
    ) -> Res<()> {
        self.change(
            "update agents set ai = ?2, model = ?3, effort = ?4, permissions = ?5 where id = ?1",
            [id, ai.as_str(), model, effort, how],
        )
    }

    /// What the person calls it, what it is for and its face.
    pub fn set_agent_look(&self, a: &Agent) -> Res<()> {
        self.change(
            "update agents set name = ?2, job = ?3, face = ?4, is_named = ?5 where id = ?1",
            params![a.id, a.name, a.job, a.face, a.is_named],
        )
    }

    pub fn set_hooks_off(&self, id: &str, off: &[String]) -> Res<()> {
        let off = serde_json::to_string(off).unwrap_or_default();
        self.change("update agents set hooks_off = ?2 where id = ?1", [id, &off])
    }

    pub fn agent_turns(&self, agent: &str) -> Res<Vec<AgentTurn>> {
        self.read_agent_turns("agent = ?1", [agent])
    }

    /// Those that an AI is answering, or was when Lacrax closed.
    pub fn open_agent_turns(&self) -> Res<Vec<AgentTurn>> {
        self.read_agent_turns("closed = 0", [])
    }

    fn read_agent_turns(&self, which: &str, values: impl Params) -> Res<Vec<AgentTurn>> {
        let columns = "id, agent, ai, instruction, answer, pid, started_at, closed, asked_at, images, attached, made";
        let ask = format!("select {columns} from agent_turns where {which} order by n");
        self.all(&ask, values, read_agent_turn)
    }

    pub fn create_agent_turn(&self, t: &AgentTurn) -> Res<()> {
        self.change(
            "insert into agent_turns (id, agent, ai, instruction, pid, started_at, asked_at, images, attached) values (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![t.id, t.agent, t.ai.as_str(), t.instruction, t.pid, t.started_at as i64, t.asked_at, t.images, json!(t.attached).to_string()],
        )
    }

    pub fn close_agent_turn(&self, id: &str, answer: &str, made: &Value) -> Res<()> {
        self.change(
            "update agent_turns set closed = 1, answer = ?2, made = ?3 where id = ?1",
            [id, answer, &made.to_string()],
        )
    }
}
