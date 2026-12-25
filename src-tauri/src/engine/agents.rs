//! The agents of the person: an AI puts them together by talking, and the person says yes or no.

use super::{Engine, Event, Prompt, chats::rules_of, turns};
use crate::{
    ai::{self, Ai, EventReader, Launch, permissions::diff_lines},
    claude::{self, Piece, plugin, plugin::Files},
    common::{Problem, Reason, Res, now},
    db::{Agent, AgentTurn, Proposal, SavedTask, Task},
    git,
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
};
use uuid::Uuid;

/// The AI only writes a proposal: it has no tools, and Lacrax is who writes the files.
const BUILDING: &str = include_str!("building.md");

/// An agent, as its page shows it.
#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct AgentPage {
    pub pieces: Vec<Piece>,
    pub suggestion: Option<Suggestion>,
    pub problem: Option<Problem>,
    /// Somebody changed by hand what acts by itself: until it is approved, it takes no tasks.
    pub is_changed: bool,
    /// All that would act by itself after saying yes, if it is not what was approved already.
    pub to_approve: Vec<Piece>,
    /// The same, word by word: a yes is only for this.
    pub seen: String,
    pub talk: Vec<Talk>,
}

/// What the person asked of it, and what was answered. Empty: it did not get to answer.
#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Talk {
    pub asked: String,
    pub answer: String,
    pub by: Ai,
}

/// What an AI proposes, compared with what the agent is today.
#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Suggestion {
    pub id: String,
    pub edits: Vec<FileEdit>,
}

#[derive(Serialize, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct FileEdit {
    /// Empty when what changes is its name, or what is said of it.
    pub file: String,
    /// Each line behind its sign, as in the changes of a task.
    pub lines: String,
}

/// What a project tells to whoever works in it, with an agent or without.
#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct ProjectPage {
    pub pieces: Vec<Piece>,
    /// The branch that the person has open.
    pub branch: String,
}

/// What an AI proposes. A file without a text goes away.
#[derive(Default)]
struct Draft {
    name: String,
    job: String,
    about: String,
    files: BTreeMap<String, Option<String>>,
}

/// What it says, and its proposal if it brought one. A broken one is not taken for words.
fn split_draft(text: &str) -> (String, Option<Res<Draft>>) {
    // Models dress it up now and then, in bold or inside a block of code.
    let is_mark = |line: &&str| undressed(line) == "<proposal>";
    let Some(line) = text.lines().find(is_mark) else { return (text.trim().to_owned(), None) };
    let at = line.as_ptr() as usize - text.as_ptr() as usize;
    let said = text[..at].trim_end();
    let said = said.strip_suffix("```xml").or(said.strip_suffix("```")).unwrap_or(said);
    let draft = read_draft(text[at + line.len()..].lines()).ok_or(Reason::AgentUnclear.into());
    (said.trim().to_owned(), Some(draft))
}

fn undressed(line: &str) -> &str {
    line.trim_matches(|c: char| c.is_whitespace() || "*`".contains(c))
}

/// Nothing is guessed: with a line out of place, or cut before its end, there is no proposal.
fn read_draft<'a>(mut lines: impl Iterator<Item = &'a str>) -> Option<Draft> {
    let mut draft = Draft::default();
    loop {
        let line = undressed(lines.next()?);
        let path = |open: &str| line.strip_prefix(open)?.split_once('"').map(|(path, _)| path);
        if line == "</proposal>" {
            return Some(draft);
        } else if let Some(path) = path("<remove path=\"") {
            draft.files.insert(path.into(), None);
        } else if let Some(path) = path("<file path=\"") {
            let mut text = Vec::new();
            loop {
                let line = lines.next()?;
                match line.trim_end() {
                    "</file>" => break,
                    // The one before was left open: what follows would end up inside it.
                    "</proposal>" => return None,
                    end if end.starts_with("<file path=") => return None,
                    _ => text.push(line),
                }
            }
            draft.files.insert(path.into(), Some(text.join("\n")));
        } else if !line.is_empty() {
            let (key, value) = line.split_once(':')?;
            let place = match undressed(key) {
                "name" => &mut draft.name,
                "job" => &mut draft.job,
                "about" => &mut draft.about,
                _ => return None,
            };
            *place = undressed(value).into();
        }
    }
}

/// The same, for the AI to see how the agent is now.
fn write_draft(name: &str, job: &str, about: &str, files: &Files) -> String {
    let mut all = format!("<proposal>\nname: {name}\njob: {job}\nabout: {about}\n");
    for (path, text) in files {
        all.push_str(&format!("<file path=\"{path}\">\n{text}\n</file>\n"));
    }
    all + "</proposal>\n"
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

/// In one line, and short enough for the sidebar.
fn clean(s: &str, most: usize) -> String {
    ai::truncate_text(s.lines().next().unwrap_or_default().trim(), most)
}

fn or<'a>(new: &'a str, old: &'a str) -> &'a str {
    if new.trim().is_empty() { old } else { new.trim() }
}

fn edits(a: &Agent, files: &Files, p: &Proposal) -> Vec<FileEdit> {
    let mut all = Vec::new();
    let about = |name: &str, job: &str, about: &str| {
        [name, job, about].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join("\n")
    };
    let before = about(&a.name, &a.job, &a.about);
    let [name, job, words] = a.after(p);
    let after = about(name, job, words);
    if !a.is_draft && before != after {
        all.push(FileEdit { file: String::new(), lines: diff_lines(&before, &after) });
    }
    for (path, text) in &p.files {
        let before = files.get(path).map(String::as_str).unwrap_or_default();
        let lines = diff_lines(before, text.as_deref().unwrap_or_default());
        all.push(FileEdit { file: path.clone(), lines });
    }
    all
}

/// It works with the AI that put it together, until the person says another one.
fn new_agent(ai: Ai) -> Agent {
    let id = Uuid::new_v4().to_string();
    let permissions = "default".into();
    Agent { face: id.clone(), id, ai, permissions, is_draft: true, ..Default::default() }
}

impl Engine {
    fn agent_folder(&self, id: &str) -> PathBuf {
        self.home.join("agents").join(id)
    }

    /// The agent of a task, next to its copy and with the same life.
    pub(super) fn crew_folder(&self, task: &str) -> PathBuf {
        self.home.join("crew").join(task)
    }

    fn live_agent(&self, id: &str) -> Res<Agent> {
        let agent = self.db().agent(id)?.filter(|a| !a.is_gone);
        agent.ok_or(Reason::AgentMissing.into())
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

    /// Starts an agent from what the person wants it for. It comes to be when they say yes.
    pub fn build_agent(&self, p: Prompt) -> Res<String> {
        let _step = self.lock_step();
        let agent = new_agent(p.ai);
        self.db().create_agent(&agent, now())?;
        if let Err(problem) = self.ask_builder(&agent, &p) {
            self.db().forget_agent(&agent.id)?;
            return Err(problem);
        }
        Ok(agent.id)
    }

    /// Asks for a change in it. What was proposed before goes on being part of it.
    pub fn tell_agent(&self, id: &str, p: Prompt) -> Res<()> {
        let _step = self.lock_step();
        let agent = self.live_agent(id)?;
        if agent.builder.is_some() {
            return Err(Reason::AgentBusy.into());
        }
        self.ask_builder(&agent, &p)
    }

    fn ask_builder(&self, a: &Agent, p: &Prompt) -> Res<()> {
        let text = p.text.trim();
        if text.is_empty() {
            return Err(Reason::PromptEmpty.into());
        }
        let program = self.program(p.ai)?;
        let id = Uuid::new_v4().to_string();
        let run = self.run(&id);
        let failed = |e: std::io::Error| Reason::PromptNotSaved.with(e);
        fs::create_dir_all(&run).map_err(failed)?;
        let files = with(&self.files_of(a)?, a.proposal.as_ref());
        let told = self.db().agent_turns(&a.id)?;
        let asked = request(a, &files, &told, text);
        fs::write(run.join("instruction.txt"), asked).map_err(failed)?;
        let launch = Launch {
            run: &run,
            folder: &self.home,
            session: "",
            is_new: true,
            model: &p.model,
            effort: &p.effort,
            permissions: "default",
            seconds: 60,
            rules: BUILDING,
            plugin: None,
            reads: &[],
            only_answers: true,
        };
        let (pid, started_at) = p.ai.launch(&program, &self.program, &launch)?;
        let saved = self.db().create_agent_turn(&AgentTurn {
            id,
            agent: a.id.clone(),
            ai: p.ai,
            instruction: text.into(),
            answer: String::new(),
            pid,
            started_at,
            closed: false,
        });
        if saved.is_err() {
            ai::stop(pid, started_at);
        }
        saved?;
        (self.notify)(Event::Tasks);
        Ok(())
    }

    /// Those that ended, also while Lacrax was closed, leave their proposal for the person.
    pub(super) fn check_builders(&self) -> Res<()> {
        // Read before: the history cannot be asked for twice at once.
        let open = self.db().open_agent_turns()?;
        for turn in open {
            if !ai::is_alive(turn.pid, turn.started_at) {
                self.finish_builder(&turn, None)?;
            }
        }
        Ok(())
    }

    pub(super) fn stop_builders(&self) -> Res<()> {
        let open = self.db().open_agent_turns()?;
        for turn in open {
            ai::stop(turn.pid, turn.started_at);
            self.finish_builder(&turn, Some(Reason::StoppedByPerson.into()))?;
        }
        Ok(())
    }

    /// The person does not want to wait for what it was going to propose.
    pub fn stop_agent(&self, id: &str) -> Res<()> {
        let _step = self.lock_step();
        let open = self.db().open_agent_turns()?;
        for turn in open.iter().filter(|t| t.agent == id) {
            ai::stop(turn.pid, turn.started_at);
            self.finish_builder(turn, Some(Reason::StoppedByPerson.into()))?;
        }
        Ok(())
    }

    fn finish_builder(&self, turn: &AgentTurn, stopped: Option<Problem>) -> Res<()> {
        let run = self.run(&turn.id);
        let mut reader = EventReader::new(turn.ai, "");
        reader.read(&run.join("events.jsonl"));
        let limits = reader.new_limits();
        if !limits.is_empty() {
            self.learn_limits(turn.ai, limits)?;
        }
        if let Some(f) = &reader.finish {
            self.learn_session(turn.ai, f)?;
        }
        let (said, draft) = match (stopped, reader.finish.take()) {
            (Some(problem), _) => (String::new(), Some(Err(problem))),
            (_, Some(f)) if !f.error => split_draft(&f.text),
            (_, Some(f)) => {
                let problem = f.reason.map_or_else(|| turn.ai.said(&f.text), |r| r.with(&f.text));
                (String::new(), Some(Err(problem)))
            }
            (_, None) => {
                let err = fs::read_to_string(run.join("err.log")).unwrap_or_default();
                let is_said = !reader.initialized && !err.trim().is_empty();
                let problem =
                    if is_said { turn.ai.said(&err) } else { Reason::ProcessClosed.into() };
                (String::new(), Some(Err(problem)))
            }
        };
        let agent = match self.live_agent(&turn.agent) {
            Ok(agent) => agent,
            // Nobody is left to read it.
            Err(_) => return self.db().close_agent_turn(&turn.id, &said),
        };
        let outcome = draft.map(|draft| self.propose(&agent, &turn.id, draft?));
        let db = self.db();
        db.close_agent_turn(&turn.id, &said)?;
        match outcome {
            // It only talked: what there was to look at stays.
            None => db.set_proposal(&agent.id, &agent.proposal, &None)?,
            Some(Ok(proposal)) => db.set_proposal(&agent.id, &proposal, &None)?,
            Some(Err(problem)) => db.set_proposal(&agent.id, &agent.proposal, &Some(problem))?,
        }
        drop(db);
        (self.notify)(Event::Tasks);
        Ok(())
    }

    /// Joins what it proposes now to what was waiting, without what is already like that.
    fn propose(&self, a: &Agent, id: &str, draft: Draft) -> Res<Option<Proposal>> {
        let files = self.files_of(a)?;
        let mut all = a.proposal.clone().unwrap_or_default();
        all.id = id.into();
        for (old, new, most) in [
            (&mut all.name, &draft.name, LONGEST),
            (&mut all.job, &draft.job, LONGEST),
            (&mut all.about, &draft.about, 300),
        ] {
            *old = clean(or(new, old), most);
        }
        all.files.extend(draft.files);
        all.files.retain(|path, text| files.get(path) != text.as_ref());
        plugin::check(&with(&files, Some(&all)))?;
        if a.is_draft && a.after(&all)[0].is_empty() {
            return Err(Reason::AgentUnclear.into());
        }
        let is_nothing = !a.is_draft && edits(a, &files, &all).is_empty();
        Ok((!is_nothing).then_some(all))
    }

    pub fn agent_page(&self, id: &str) -> Res<AgentPage> {
        let (agent, turns) = {
            let db = self.db();
            (db.agent(id)?.ok_or(Reason::AgentMissing)?, db.agent_turns(id)?)
        };
        let told =
            |turn: AgentTurn| Talk { asked: turn.instruction, answer: turn.answer, by: turn.ai };
        let talk = turns.into_iter().map(told).collect();
        let mut page = AgentPage {
            pieces: Vec::new(),
            suggestion: None,
            problem: agent.problem.clone(),
            is_changed: false,
            to_approve: Vec::new(),
            seen: String::new(),
            talk,
        };
        if agent.is_gone {
            return Ok(page);
        }
        let read = self.files_of(&agent).and_then(|files| {
            // One that nobody proposed yet has nothing to be checked.
            let is_there = !agent.is_draft || agent.proposal.is_some();
            let after = with(&files, agent.proposal.as_ref());
            if is_there {
                plugin::check(&after).map(|()| (files, after))
            } else {
                Ok((files, after))
            }
        });
        let (files, after) = match read {
            Ok(read) => read,
            // Changed by hand into something that is not an agent: it says where.
            Err(problem) => {
                page.problem = Some(problem);
                return Ok(page);
            }
        };
        page.is_changed = !agent.is_draft && plugin::acts_alone(&files) != agent.approved;
        page.pieces =
            plugin::pieces(if agent.is_draft { &after } else { &files }, &agent.hooks_off);
        page.seen = plugin::acts_alone(&after);
        if page.seen != agent.approved {
            let acts =
                |p: &Piece| [claude::PieceKind::Hook, claude::PieceKind::Server].contains(&p.kind);
            page.to_approve = plugin::pieces(&after, &[]).into_iter().filter(acts).collect();
        }
        page.suggestion = agent
            .proposal
            .as_ref()
            .map(|p| Suggestion { id: p.id.clone(), edits: edits(&agent, &files, p) });
        Ok(page)
    }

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
            self.db().forget_agent(id)?;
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
            self.db().forget_agent(id)?;
        } else {
            self.db().set_agent_gone(id)?;
            // Something that has it open does not bring it back: nobody can choose it.
            let _ = fs::remove_dir_all(self.agent_folder(id));
        }
        (self.notify)(Event::Tasks);
        Ok(())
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
        let agent = new_agent(Ai::ALL.into_iter().find(is_here).unwrap_or_default());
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

    pub fn project_page(&self, project: &str) -> Res<ProjectPage> {
        let folder = PathBuf::from(self.db().project(project)?.path);
        let branch = git::current_branch(&folder).unwrap_or_default();
        Ok(ProjectPage { pieces: claude::of_project(&folder), branch })
    }

    pub fn save_task(&self, project: &str, p: &Prompt) -> Res<()> {
        let text = p.text.trim();
        if text.is_empty() {
            return Err(Reason::PromptEmpty.into());
        }
        let name = ai::truncate_text(text.lines().next().unwrap_or(text).trim(), 60);
        let db = self.db();
        // Asked for again just as it was, it is the same one.
        let is_same = |s: &SavedTask| {
            s.instruction == text && s.project == project && s.ai == p.ai && s.agent == p.agent
        };
        if !db.saved_tasks()?.iter().any(is_same) {
            db.save_task(&SavedTask {
                id: Uuid::new_v4().to_string(),
                name,
                instruction: text.into(),
                project: db.project(project)?.id,
                ai: p.ai,
                agent: p.agent.clone(),
            })?;
        }
        drop(db);
        (self.notify)(Event::Tasks);
        Ok(())
    }

    /// The agent that a new task asks for, as it is right now. Empty when it asks for none.
    pub(super) fn plugin_for(&self, p: &Prompt) -> Res<String> {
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

    /// What the agent of a task is told, and its folder: new each turn, whatever it did to it.
    pub(super) fn crew_of(&self, t: &Task) -> Res<Option<(String, PathBuf)>> {
        if t.agent.is_empty() {
            return Ok(None);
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
        let general = rules_of(t);
        let rules = format!(
            "{general}\n\nYou are {name}, an agent that this person put together.{skills} This is how \
             you work, unless it goes against what is said above:\n\n{how}"
        );
        Ok(Some((rules, folder)))
    }
}

/// An agent as it was when a task was asked of it. What changes later is for the next ones.
#[derive(Serialize, Deserialize)]
struct Crew {
    name: String,
    about: String,
    files: Files,
}

/// All that the AI needs to know, each time: any of them can go on with what another one began.
fn request(a: &Agent, files: &Files, told: &[AgentTurn], text: &str) -> String {
    let mut all = String::new();
    if files.is_empty() {
        all.push_str("The agent does not exist yet: propose it whole.\n");
    } else {
        let p = a.proposal.clone().unwrap_or_default();
        let [name, job, about] = a.after(&p);
        let now = write_draft(name, job, about, files);
        all.push_str(&format!("The agent as it is now:\n{now}"));
    }
    if a.is_named {
        for (what, own) in [("name", &a.name), ("job", &a.job)].iter().filter(|x| !x.1.is_empty()) {
            all.push_str(&format!("\nThe person chose its {what}, {own}: keep it.\n"));
        }
    }
    if !told.is_empty() {
        all.push_str("\nWhat was said before:\n");
        for turn in told {
            all.push_str(&format!("Person: {}\nYou: {}\n", turn.instruction, turn.answer));
        }
    }
    all.push_str(&format!("\nWhat the person asks for now:\n{text}\n"));
    all
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_proposal_is_told_from_what_it_says_however_it_is_dressed() {
        let whole = "<proposal>\nname: Mara\n**job:** Texts: all\n\n\
             <file path=\"instructions.md\">\n\n  Say <proposal>\n\n</file>\n\
             <remove path=\"hooks/hooks.json\"/>\n</proposal>";
        for text in [
            format!("Here she is.\n{whole}"),
            format!("Here she is.\r\n\r\n{}\r\n", whole.replace('\n', "\r\n")),
            format!("Here she is.\n\n```xml\n{whole}\n```"),
        ] {
            let (said, draft) = split_draft(&text);
            let draft = draft.unwrap().unwrap_or_else(|_| panic!("not read in {text:?}"));
            let who = (said.as_str(), draft.name.as_str(), draft.job.as_str());
            assert_eq!(who, ("Here she is.", "Mara", "Texts: all"), "{text:?}");
            let how = Some("\n  Say <proposal>\n".to_owned());
            let files = [("hooks/hooks.json".into(), None), ("instructions.md".into(), how)];
            assert_eq!(draft.files, BTreeMap::from(files), "{text:?}");
        }
        assert!(split_draft("Which shop is it for? Tell me before a <proposal>.").1.is_none());
    }

    #[test]
    fn a_proposal_that_is_cut_or_out_of_place_is_not_half_read() {
        let file = |path: &str| format!("<file path=\"{path}\">\nx\n");
        for body in [
            "name: Mara\n".to_owned(),
            file("instructions.md"),
            format!("{}</proposal>", file("instructions.md")),
            format!("{}{}</file>\n</proposal>", file("instructions.md"), file("agents/a.md")),
            "Here are its files\n</proposal>".into(),
        ] {
            let broken = split_draft(&format!("Here.\n<proposal>\n{body}")).1.unwrap();
            assert_eq!(broken.err().map(|p| p.reason), Some(Reason::AgentUnclear), "{body:?}");
        }
    }

    #[test]
    fn what_an_ai_is_shown_reads_back_the_same() {
        let texts = [("instructions.md", "One.\n"), ("skills/a/SKILL.md", "---\nname: a\n---")];
        let files: Files = texts.map(|(path, text)| (path.into(), text.into())).into();
        let draft = split_draft(&write_draft("Mara", "Texts", "Writes.", &files)).1.unwrap();
        let Ok(draft) = draft else { panic!("not read") };
        assert_eq!((draft.name.as_str(), draft.about.as_str()), ("Mara", "Writes."));
        assert_eq!(draft.files, files.into_iter().map(|(path, text)| (path, Some(text))).collect());
    }

    #[test]
    fn a_proposal_shows_only_what_would_change() {
        let files = Files::from([("instructions.md".into(), "One\nTwo".into())]);
        let a = Agent { name: "Mara".into(), job: "Texts".into(), ..Default::default() };
        let p = Proposal {
            name: "Mar".into(),
            files: BTreeMap::from([("instructions.md".into(), Some("One\nThree".into()))]),
            ..Default::default()
        };
        let edit = |file: &str, lines: &str| FileEdit { file: file.into(), lines: lines.into() };
        let expected =
            [edit("", "- Mara\n+ Mar\n  Texts"), edit("instructions.md", "  One\n- Two\n+ Three")];
        assert_eq!(edits(&a, &files, &p), expected);
        assert_eq!(edits(&Agent { is_draft: true, ..a }, &files, &p).len(), 1, "it had no name");
    }
}
