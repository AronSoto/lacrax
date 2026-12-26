//! An agent, as its page shows it.

use super::{LONGEST, clean, made::Made, made::Stage, with};
use crate::{
    ai::{Ai, permissions::diff_lines},
    claude::{self, Piece, plugin, plugin::Files},
    common::{Problem, Reason, Res},
    db::{Agent, AgentTurn, Attached, Proposal},
    engine::Engine,
};
use serde::Serialize;

/// An agent, as its page shows it.
#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct AgentPage {
    /// How it would be called, also while its AI is still writing the rest.
    pub name: String,
    pub job: String,
    pub about: String,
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
    /// How many images went with it, and the files and folders.
    pub images: u32,
    pub attached: Vec<Attached>,
    pub answer: String,
    pub by: Ai,
    /// What it wrote for this, in its order.
    pub made: Vec<Made>,
    /// What it is with. Nothing: it is over.
    pub stage: Option<Stage>,
    #[cfg_attr(test, ts(type = "number"))]
    pub asked_at: i64,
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

pub(super) fn edits(a: &Agent, files: &Files, p: &Proposal) -> Vec<FileEdit> {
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

impl Engine {
    pub fn agent_page(&self, id: &str) -> Res<AgentPage> {
        let (agent, turns) = {
            let db = self.db();
            (db.agent(id)?.ok_or(Reason::AgentMissing)?, db.agent_turns(id)?)
        };
        let open = turns.last().filter(|t| !t.closed).map(|t| self.written_so_far(t));
        let told = |turn: AgentTurn| Talk {
            asked: turn.instruction,
            images: turn.images,
            attached: turn.attached,
            answer: turn.answer,
            by: turn.ai,
            made: serde_json::from_value(turn.made).unwrap_or_default(),
            stage: None,
            asked_at: turn.asked_at,
        };
        let talk = turns.into_iter().map(told).collect();
        let mut page = AgentPage {
            name: agent.name.clone(),
            job: agent.job.clone(),
            about: agent.about.clone(),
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
        let mut shown = if agent.is_draft { after.clone() } else { files.clone() };
        if let (Some((draft, stage)), Some(last)) = (open, page.talk.last_mut()) {
            last.made = draft.made(&after);
            last.stage = Some(stage);
            if agent.is_draft {
                let [name, job, about] = [&draft.name, &draft.job, &draft.about];
                let p = Proposal {
                    name: clean(name, LONGEST),
                    job: clean(job, LONGEST),
                    about: about.clone(),
                    files: draft.files,
                    ..Default::default()
                };
                shown = with(&shown, Some(&p));
                [page.name, page.job, page.about] = agent.after(&p).map(str::to_owned);
            }
        }
        page.pieces = plugin::pieces(&shown, &agent.hooks_off);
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
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;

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
