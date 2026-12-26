//! What is seen of an agent while its AI puts it together, and what the person gives to build it.

use super::{ImageAttachment, attached};
use crate::{
    ai::Ai,
    claude::{PieceKind, plugin, plugin::Files},
    common::{Reason, Res},
    db::Attached,
};
use serde::{Deserialize, Serialize};
use std::{fs, path::Path};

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

/// All that is given in one go, in letters: it goes with every request, and each one is paid for.
pub(super) const MOST: usize = 200 * 1024;

/// What a folder says of itself. Nothing else of it is opened.
const TOLD_BY_A_FOLDER: [&str; 4] = ["README.md", "README.txt", "CLAUDE.md", "AGENTS.md"];

/// Whoever builds it opens nothing: what it has to know goes written in what is asked.
pub(super) fn words_of(given: &[Attached]) -> Res<String> {
    let mut all = String::new();
    for one in given {
        let path = Path::new(&one.path);
        if !one.is_folder {
            all.push_str(&quoted(&one.name, &text_of(&one.name, path)?));
            continue;
        }
        let mut names: Vec<_> = fs::read_dir(path)
            .map_err(|e| Reason::FileUnreadable.with(format!("{}: {e}", path.display())))?
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names.truncate(200);
        all.push_str(&quoted(&format!("{}/", one.name), &names.join("\n")));
        for name in TOLD_BY_A_FOLDER {
            let file = path.join(name);
            // A link can lead out of the folder, to what nobody chose to give.
            if !fs::symlink_metadata(&file).is_ok_and(|about| about.is_file()) {
                continue;
            }
            // One that is not text is not worth stopping for.
            if let Ok(text) = text_of(name, &file) {
                all.push_str(&quoted(&format!("{}/{name}", one.name), &text));
            }
        }
    }
    if all.len() > MOST {
        let names: Vec<_> = given.iter().map(|x| x.name.as_str()).collect();
        return Err(Reason::AttachedTooLong.with(names.join(", ")));
    }
    Ok(all)
}

fn text_of(name: &str, path: &Path) -> Res<String> {
    let unreadable = |e| Reason::FileUnreadable.with(format!("{}: {e}", path.display()));
    if fs::metadata(path).map_err(unreadable)?.len() > MOST as u64 {
        return Err(Reason::AttachedTooLong.with(name));
    }
    let text = String::from_utf8(fs::read(path).map_err(unreadable)?).ok();
    // A zero is in no text, and it is in almost everything else.
    text.filter(|t| !t.contains('\0')).ok_or(Reason::AttachedNotText.with(name))
}

fn quoted(name: &str, text: &str) -> String {
    format!("<given name=\"{}\">\n{}\n</given>\n", name.replace('"', "'"), text.trim_end())
}

/// What goes with a request is kept next to it: the next ones are told it again.
pub(super) fn keep(
    run: &Path,
    images: &[ImageAttachment],
    given: &[Attached],
) -> Res<(Vec<Attached>, String)> {
    attached::keep_images(&run.join("attachments"), images)?;
    let kept = attached::keep_files(&run.join("files"), given)?;
    let words = words_of(&kept)?;
    Ok((kept, words))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::TestFolder;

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

    #[test]
    fn of_a_folder_only_what_it_says_of_itself_is_given() {
        let folder = TestFolder::new();
        std::fs::write(folder.join("README.md"), "The shop.").unwrap();
        std::fs::write(folder.join(".env"), "KEY=secret").unwrap();
        let one = |name: &str, path: &Path, is_folder| Attached {
            name: name.into(),
            path: path.to_string_lossy().into_owned(),
            is_folder,
        };
        let words = words_of(&[one("shop", &folder, true)]).unwrap();
        assert!(words.contains("<given name=\"shop/README.md\">\nThe shop.\n</given>"), "{words}");
        assert!(words.contains(".env") && !words.contains("secret"), "{words}");
        let failed = |name: &str, bytes: &[u8]| {
            let path = folder.join(name);
            std::fs::write(&path, bytes).unwrap();
            words_of(&[one(name, &path, false)]).unwrap_err().reason
        };
        // One that leads out of it is of somebody else, and nobody chose to give it.
        #[cfg(unix)]
        {
            let secret = TestFolder::new();
            std::fs::write(secret.join("key"), "secret").unwrap();
            std::os::unix::fs::symlink(secret.join("key"), folder.join("CLAUDE.md")).unwrap();
            let words = words_of(&[one("shop", &folder, true)]).unwrap();
            assert!(!words.contains("secret"), "{words}");
        }
        assert_eq!(failed("a.pdf", b"%PDF-1.7\n\xff\xfe\0"), Reason::AttachedNotText);
        assert_eq!(failed("long.txt", &vec![b'a'; MOST + 1]), Reason::AttachedTooLong);
    }
}
