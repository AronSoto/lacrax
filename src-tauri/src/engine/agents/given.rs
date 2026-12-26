//! What the person gives to build an agent, in letters: whoever builds it opens nothing.

use crate::{
    ai::Run,
    common::{Reason, Res},
    db::{AgentTurn, Attached},
    engine::{ImageAttachment, attached},
};
use std::{fs, path::Path};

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
    run: &Run,
    images: &[ImageAttachment],
    given: &[Attached],
) -> Res<(Vec<Attached>, String)> {
    attached::keep_images(&run.attachments(), images)?;
    let kept = attached::keep_files(&run.files(), given)?;
    let words = words_of(&kept)?;
    Ok((kept, words))
}

/// What went with the requests before, as far as it fits: the newest first.
pub(super) fn given_before(told: &[AgentTurn], mut room: usize) -> String {
    let mut all = Vec::new();
    // One by one: what cannot be read any more does not take the rest with it.
    for one in told.iter().rev().flat_map(|t| t.attached.iter().rev()) {
        let Ok(words) = words_of(std::slice::from_ref(one)) else { continue };
        if words.len() <= room {
            room -= words.len();
            all.push(words);
        }
    }
    all.into_iter().rev().collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::TestFolder;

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
