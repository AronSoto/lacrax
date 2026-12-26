//! What is seen of an agent while its AI puts it together.

use crate::claude::{PieceKind, plugin, plugin::Files};
use serde::{Deserialize, Serialize};

/// One thing that its AI wrote, or took away. Without a kind, it is what the agent is called.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Made {
    pub kind: Option<PieceKind>,
    /// Empty for the instructions, which need no name.
    pub name: String,
    pub is_gone: bool,
}

/// What its AI is with right now.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Default)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum Stage {
    #[default]
    Thinking,
    Writing(PieceKind),
    /// All is written, and Lacrax looks at it before the person does.
    Checking,
}

/// What a file of an agent is. A document of a skill is only a part of it.
fn kind_of(path: &str) -> Option<PieceKind> {
    match path {
        plugin::INSTRUCTIONS => Some(PieceKind::Instructions),
        plugin::SERVERS => Some(PieceKind::Server),
        plugin::HOOKS => Some(PieceKind::Hook),
        _ if path.starts_with("skills/") => Some(PieceKind::Skill),
        _ if path.starts_with("agents/") => Some(PieceKind::Helper),
        _ if path.starts_with("hooks/") => Some(PieceKind::Hook),
        _ => None,
    }
}

pub(super) fn stage_of(path: &str) -> Stage {
    kind_of(path).map_or(Stage::Thinking, Stage::Writing)
}

/// In the order it was written. Each piece once, by the name that the person reads.
pub(super) fn made(name: &str, files: &[(String, Option<String>)], before: &Files) -> Vec<Made> {
    let mut all = Vec::new();
    if !name.is_empty() {
        all.push(Made { kind: None, name: name.into(), is_gone: false });
    }
    for (path, text) in files {
        let old = before.get(path);
        let Some(text) = text.as_ref().or(old) else { continue };
        let is_gone = files.iter().any(|(p, text)| p == path && text.is_none());
        let one = Files::from([(path.clone(), text.clone())]);
        let pieces = plugin::pieces(&one, &[]).into_iter();
        all.extend(pieces.map(|p| Made { kind: Some(p.kind), name: p.name, is_gone }));
    }
    all
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_was_written_is_told_in_its_order_and_by_its_name() {
        let skill =
            "---\nname: post\ndescription: To write a post\n---\n# A post of the blog\n\nOne.";
        let gone = "---\nname: old\ndescription: x\n---\n# An old one\n";
        let files = [
            ("skills/post/SKILL.md".to_owned(), Some(skill.to_owned())),
            ("skills/post/how.md".into(), Some("Only a document of it".into())),
            ("instructions.md".into(), Some("One idea per text.".into())),
            ("skills/old/SKILL.md".into(), None),
        ];
        let before = Files::from([("skills/old/SKILL.md".into(), gone.into())]);
        let told: Vec<_> = made("Mara", &files, &before)
            .into_iter()
            .map(|m| (m.kind, m.name, m.is_gone))
            .collect();
        let expected = [
            (None, "Mara", false),
            (Some(PieceKind::Skill), "A post of the blog", false),
            (Some(PieceKind::Instructions), "", false),
            (Some(PieceKind::Skill), "An old one", true),
        ];
        assert_eq!(told, expected.map(|(kind, name, gone)| (kind, name.to_owned(), gone)));
    }
}
