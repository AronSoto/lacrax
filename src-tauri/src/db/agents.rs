//! The agents of the person, what they asked of each one, and the tasks they keep to repeat.

use super::{Agent, AgentTurn, Db, Proposal, SavedTask, db_error};
use crate::{
    ai::Ai,
    common::{Problem, Res},
};
use rusqlite::{OptionalExtension, Params, Row, params};
use serde_json::{Value, json};

const AGENT_COLUMNS: &str = "id, name, job, about, face, model, effort, permissions, is_draft, is_gone, approved, hooks_off, proposal, problem, ai, is_named, is_pinned, \
(select ai from agent_turns where agent = agents.id and closed = 0 limit 1)";

fn read_agent(r: &Row) -> rusqlite::Result<Agent> {
    let json = |i: usize| -> rusqlite::Result<String> { r.get(i) };
    let proposal: Option<Proposal> = serde_json::from_str(&json(12)?).unwrap_or_default();
    let problem: Option<Problem> = serde_json::from_str(&json(13)?).unwrap_or_default();
    let is_draft: bool = r.get(8)?;
    let builder = r.get::<_, Option<String>>(17)?.map(|ai| Ai::from_text(&ai).unwrap_or_default());
    let mut agent = Agent {
        id: r.get(0)?,
        name: r.get(1)?,
        job: r.get(2)?,
        about: r.get(3)?,
        is_named: r.get(15)?,
        face: r.get(4)?,
        ai: Ai::from_text(&json(14)?).unwrap_or_default(),
        model: r.get(5)?,
        effort: r.get(6)?,
        permissions: r.get(7)?,
        is_draft,
        is_gone: r.get(9)?,
        is_waiting: builder.is_none() && (is_draft || proposal.is_some() || problem.is_some()),
        is_pinned: r.get(16)?,
        builder,
        approved: r.get(10)?,
        hooks_off: serde_json::from_str(&json(11)?).unwrap_or_default(),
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
        id: r.get(0)?,
        agent: r.get(1)?,
        ai: Ai::from_text(&r.get::<_, String>(2)?).unwrap_or_default(),
        instruction: r.get(3)?,
        answer: r.get(4)?,
        pid: r.get(5)?,
        started_at: r.get::<_, i64>(6)? as u64,
        closed: r.get(7)?,
        asked_at: r.get(8)?,
        images: r.get(9)?,
        attached: serde_json::from_str(&r.get::<_, String>(10)?).unwrap_or_default(),
        made: serde_json::from_str(&r.get::<_, String>(11)?).unwrap_or_default(),
    })
}

impl Db {
    fn change(&self, sql: &str, values: impl Params) -> Res<()> {
        self.0.execute(sql, values).map_err(db_error).map(drop)
    }

    /// Also those that are gone: the tasks they did still have their face.
    pub fn agents(&self) -> Res<Vec<Agent>> {
        let ask = format!("select {AGENT_COLUMNS} from agents order by created_at, rowid");
        let mut q = self.0.prepare_cached(&ask).map_err(db_error)?;
        q.query_map([], read_agent).map_err(db_error)?.collect::<Result<_, _>>().map_err(db_error)
    }

    pub fn agent(&self, id: &str) -> Res<Option<Agent>> {
        let ask = format!("select {AGENT_COLUMNS} from agents where id = ?1");
        self.0.query_row(&ask, [id], read_agent).optional().map_err(db_error)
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
        let mut q = self.0.prepare_cached(&ask).map_err(db_error)?;
        q.query_map(values, read_agent_turn)
            .map_err(db_error)?
            .collect::<Result<_, _>>()
            .map_err(db_error)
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

    pub fn saved_tasks(&self) -> Res<Vec<SavedTask>> {
        let ask = "select id, name, instruction, project, ai, agent from saved order by rowid";
        let mut q = self.0.prepare(ask).map_err(db_error)?;
        let read = |r: &Row| {
            Ok(SavedTask {
                id: r.get(0)?,
                name: r.get(1)?,
                instruction: r.get(2)?,
                project: r.get(3)?,
                ai: Ai::from_text(&r.get::<_, String>(4)?).unwrap_or_default(),
                agent: r.get(5)?,
            })
        };
        q.query_map([], read).map_err(db_error)?.collect::<Result<_, _>>().map_err(db_error)
    }

    pub fn save_task(&self, s: &SavedTask) -> Res<()> {
        self.change(
            "insert into saved (id, name, instruction, project, ai, agent) values (?1, ?2, ?3, ?4, ?5, ?6)",
            [&s.id, &s.name, &s.instruction, &s.project, s.ai.as_str(), &s.agent],
        )
    }

    pub fn forget_saved(&self, id: &str) -> Res<()> {
        self.change("delete from saved where id = ?1", [id])
    }

    /// The agent of a task as it was when it was asked: what changed later is not for it.
    pub fn plugin_of(&self, task: &str) -> Res<String> {
        self.0
            .query_row("select plugin from tasks where id = ?1", [task], |r| r.get(0))
            .map_err(db_error)
    }

    pub fn set_plugin(&self, task: &str, plugin: &str) -> Res<()> {
        self.change("update tasks set plugin = ?2 where id = ?1", [task, plugin])
    }
}
