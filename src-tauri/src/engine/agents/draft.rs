//! What an AI proposes, as it writes it: how it is read, also halfway, and how it is shown one.

use super::made::{self, Made, Stage};
use crate::{
    claude::plugin::Files,
    common::{Reason, Res},
};
use std::collections::BTreeMap;

/// What an AI proposes. A file without a text goes away.
#[derive(Default)]
pub(super) struct Draft {
    pub(super) name: String,
    pub(super) job: String,
    pub(super) about: String,
    pub(super) files: BTreeMap<String, Option<String>>,
    /// The same, as they were written.
    pub(super) order: Vec<String>,
    /// The one that is half written.
    open: String,
}

impl Draft {
    pub(super) fn made(&self, before: &Files) -> Vec<Made> {
        let of = |path: &String| Some((path.clone(), self.files.get(path)?.clone()));
        made::made(&self.name, &self.order.iter().filter_map(of).collect::<Vec<_>>(), before)
    }
}

/// What it says, and its proposal if it brought one. A broken one is not taken for words.
pub(super) fn split_draft(text: &str) -> (String, Option<Res<Draft>>) {
    let Some((said, rest)) = split_at_mark(text) else { return (text.trim().to_owned(), None) };
    let draft = read_draft(rest.lines()).ok_or(Reason::AgentUnclear.into());
    (said.to_owned(), Some(draft))
}

fn split_at_mark(text: &str) -> Option<(&str, &str)> {
    // Models dress it up now and then, in bold or inside a block of code.
    let line = text.lines().find(|line| undressed(line) == "<proposal>")?;
    let at = line.as_ptr() as usize - text.as_ptr() as usize;
    let said = text[..at].trim_end();
    let said = said.strip_suffix("```xml").or(said.strip_suffix("```")).unwrap_or(said);
    Some((said.trim(), &text[at + line.len()..]))
}

/// What is whole of a proposal that is still being written, only to be looked at.
pub(super) fn so_far(text: &str) -> (Draft, Stage) {
    let mut draft = Draft::default();
    // The last line may be half written.
    let whole = text.rfind('\n').map_or("", |at| &text[..at]);
    let Some((_, rest)) = split_at_mark(whole) else { return (draft, Stage::Thinking) };
    if read_into(&mut rest.lines(), &mut draft).is_some() {
        return (draft, Stage::Checking);
    }
    let last = Some(&draft.open).filter(|x| !x.is_empty()).or(draft.order.last());
    let stage = last.map_or(Stage::Thinking, |path| made::stage_of(path));
    (draft, stage)
}

fn undressed(line: &str) -> &str {
    line.trim_matches(|c: char| c.is_whitespace() || "*`".contains(c))
}

/// Nothing is guessed: with a line out of place, or cut before its end, there is no proposal.
fn read_draft<'a>(mut lines: impl Iterator<Item = &'a str>) -> Option<Draft> {
    let mut draft = Draft::default();
    read_into(&mut lines, &mut draft)?;
    Some(draft)
}

fn read_into<'a>(lines: &mut impl Iterator<Item = &'a str>, draft: &mut Draft) -> Option<()> {
    loop {
        let line = undressed(lines.next()?);
        let path = |open: &str| line.strip_prefix(open)?.split_once('"').map(|(path, _)| path);
        if line == "</proposal>" {
            return Some(());
        } else if let Some(path) = path("<remove path=\"") {
            draft.files.insert(path.into(), None);
            draft.order.push(path.into());
        } else if let Some(path) = path("<file path=\"") {
            let mut text = Vec::new();
            draft.open = path.into();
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
            draft.order.push(std::mem::take(&mut draft.open));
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
pub(super) fn write_draft(name: &str, job: &str, about: &str, files: &Files) -> String {
    let mut all = format!("<proposal>\nname: {name}\njob: {job}\nabout: {about}\n");
    for (path, text) in files {
        all.push_str(&format!("<file path=\"{path}\">\n{text}\n</file>\n"));
    }
    all + "</proposal>\n"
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
}
