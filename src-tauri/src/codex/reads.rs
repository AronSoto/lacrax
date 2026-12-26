//! Codex reads with commands: those that plainly read the copy do not wait, and any doubt does.

use crate::ai::{Verb, relative_path};
use std::path::{Component, Path, PathBuf};

/// The words of a command line, as Codex writes them: quoted for a shell of Unix.
fn split(line: &str) -> Option<Vec<String>> {
    let (mut words, mut word, mut quote) = (Vec::new(), None::<String>, None);
    let mut chars = line.chars();
    while let Some(c) = chars.next() {
        match (quote, c) {
            (Some(q), c) if c == q => quote = None,
            (Some('"'), '\\') => {
                let next = chars.next()?;
                let word = word.get_or_insert_default();
                if !matches!(next, '"' | '\\' | '$' | '`') {
                    word.push('\\');
                }
                word.push(next);
            }
            (None, '\\') => word.get_or_insert_default().push(chars.next()?),
            (None, '\'' | '"') => {
                word.get_or_insert_default();
                quote = Some(c);
            }
            (None, c) if c.is_whitespace() => words.extend(word.take()),
            (_, c) => word.get_or_insert_default().push(c),
        }
    }
    words.extend(word);
    quote.is_none().then_some(words)
}

/// What PowerShell runs, without the program that runs it. It is what the person reads.
pub(super) fn script(line: &str) -> Option<String> {
    let words = split(line)?;
    let (program, script) = match words.as_slice() {
        [program, flag, script] if flag == "-Command" => (program, script),
        [program, profile, flag, script] if profile == "-NoProfile" && flag == "-Command" => {
            (program, script)
        }
        _ => return None,
    };
    is_of_windows(program).then(|| script.clone())
}

/// The model can choose its shell: any other one is shown, whatever it is called.
fn is_of_windows(program: &str) -> bool {
    // Anywhere else, that path is a file that the copy of the agent can have.
    if !cfg!(windows) {
        return false;
    }
    let plain = |p: &str| p.replace('/', "\\").to_lowercase();
    let folder = |name: &str, usual: &str| plain(&std::env::var(name).unwrap_or(usual.into()));
    let program = plain(program);
    let own = format!(r"{}\system32\windowspowershell\v1.0\", folder("SystemRoot", r"C:\Windows"));
    let new = format!(r"{}\powershell\", folder("ProgramFiles", r"C:\Program Files"));
    let is_new = program.starts_with(&new) && program.ends_with(r"\pwsh.exe");
    !program.contains("..") && (program == own + "powershell.exe" || is_new)
}

#[derive(Debug, PartialEq)]
enum Token {
    Word { text: String, quoted: bool },
    Pipe,
    End,
}

/// Only what means the same everywhere: no variables, no calls, no blocks and no redirections.
fn tokens(script: &str) -> Option<Vec<Token>> {
    let mut all = Vec::new();
    let mut chars = script.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            ' ' | ',' => {}
            '|' => all.push(Token::Pipe),
            ';' => all.push(Token::End),
            '\'' | '"' => {
                let mut text = String::new();
                loop {
                    match chars.next()? {
                        x if x == c => break,
                        // Quotes inside, or what double ones expand, change where a word ends.
                        '"' | '\'' => return None,
                        '$' | '`' if c == '"' => return None,
                        x if x.is_alphanumeric() || x == ' ' || x.is_ascii_punctuation() => {
                            text.push(x)
                        }
                        _ => return None,
                    }
                }
                // Glued to another word, or with a "\" that would take the closing quote with it.
                let is_apart = chars.peek().is_none_or(|x| " ,|;".contains(*x));
                if !is_apart || text.ends_with('\\') {
                    return None;
                }
                all.push(Token::Word { text, quoted: true });
            }
            c if is_plain(c) => {
                let mut text = c.to_string();
                while let Some(x) = chars.next_if(|x| is_plain(*x)) {
                    text.push(x);
                }
                if chars.peek().is_some_and(|x| !" ,|;".contains(*x)) {
                    return None;
                }
                all.push(Token::Word { text, quoted: false });
            }
            _ => return None,
        }
    }
    Some(all)
}

fn is_plain(c: char) -> bool {
    c.is_alphanumeric() || r"_./\:-*?".contains(c)
}

/// What each value has to be for its command to stay a reading.
#[derive(Clone, Copy, PartialEq)]
enum Takes {
    /// Inside the copy.
    Path,
    /// The same, or a file of another commit: "HEAD:src/a.ts".
    Revision,
    /// It is searched for, or shown: it opens nothing.
    Text,
    Number,
    /// The name of a property, never an expression.
    Name,
}

struct Reader {
    names: &'static [&'static str],
    /// Those that take nothing.
    switches: &'static [&'static str],
    flags: &'static [(&'static str, Takes)],
    /// The first value without a flag, and the rest.
    values: Option<(Takes, Takes)>,
}

use Takes::{Name, Number, Path as Place, Revision, Text};

/// Those that can open a line.
const SOURCES: &[Reader] = &[
    Reader {
        names: &["get-content", "gc", "cat", "type"],
        switches: &["-raw"],
        flags: &[
            ("-path", Place),
            ("-literalpath", Place),
            ("-totalcount", Number),
            ("-first", Number),
            ("-head", Number),
            ("-tail", Number),
            ("-last", Number),
            ("-encoding", Name),
        ],
        values: Some((Place, Place)),
    },
    Reader {
        names: &["get-childitem", "gci", "ls", "dir"],
        switches: &["-recurse", "-force", "-file", "-directory", "-name", "-hidden"],
        flags: &[
            ("-path", Place),
            ("-literalpath", Place),
            ("-filter", Text),
            ("-include", Text),
            ("-exclude", Text),
            ("-depth", Number),
        ],
        values: Some((Place, Place)),
    },
    Reader {
        names: &["select-string", "sls"],
        switches: &["-simplematch", "-casesensitive", "-list", "-allmatches", "-notmatch"],
        flags: &[
            ("-path", Place),
            ("-literalpath", Place),
            ("-pattern", Text),
            ("-context", Number),
        ],
        values: Some((Text, Place)),
    },
    Reader {
        names: &["test-path"],
        switches: &[],
        flags: &[("-path", Place), ("-literalpath", Place), ("-pathtype", Name)],
        values: Some((Place, Place)),
    },
    Reader { names: &["get-location", "pwd"], switches: &[], flags: &[], values: None },
    Reader {
        names: &["write-output", "echo"],
        switches: &[],
        flags: &[],
        values: Some((Text, Text)),
    },
    Reader {
        names: &["rg"],
        switches: &[
            "-n",
            "--line-number",
            "-i",
            "--ignore-case",
            "-l",
            "--files-with-matches",
            "-F",
            "--fixed-strings",
            "-w",
            "--word-regexp",
            "-S",
            "--smart-case",
            "-c",
            "--count",
            "--hidden",
            "--no-heading",
            "-H",
            "--with-filename",
        ],
        flags: &[
            ("-g", Text),
            ("--glob", Text),
            ("-A", Number),
            ("-B", Number),
            ("-C", Number),
            ("-m", Number),
            ("--max-count", Number),
            ("--max-depth", Number),
            ("-t", Name),
            ("--type", Name),
        ],
        values: Some((Text, Place)),
    },
];

/// With `--files`, or with what it looks for behind `-e`, everything without a flag is a place.
const RG_FILES: Reader = Reader {
    names: &["rg"],
    switches: &["--files", "--hidden", "-n", "-i", "-l", "-S", "-w", "-F"],
    flags: &[
        ("-g", Text),
        ("--glob", Text),
        ("-e", Text),
        ("--regexp", Text),
        ("--max-depth", Number),
    ],
    values: Some((Place, Place)),
};

/// Of git, only what looks. Given a place outside the copy, `git diff` would read it.
const GIT: Reader = Reader {
    names: &["status", "diff", "log", "show", "ls-files", "rev-parse"],
    switches: &[
        "--short",
        "-s",
        "-b",
        "--branch",
        "--porcelain",
        "--stat",
        "--name-only",
        "--name-status",
        "--oneline",
        "--cached",
        "--staged",
        "--abbrev-ref",
        "--show-toplevel",
        "-p",
        "--patch",
        "--",
        "-1",
        "-2",
        "-3",
        "-5",
        "-10",
        "-20",
    ],
    flags: &[("-n", Number)],
    values: Some((Revision, Revision)),
};

/// Those that only get what another one read.
const FILTERS: &[Reader] = &[
    Reader {
        names: &["select-object", "select"],
        switches: &["-unique"],
        flags: &[
            ("-first", Number),
            ("-last", Number),
            ("-skip", Number),
            ("-property", Name),
            ("-expandproperty", Name),
        ],
        values: Some((Name, Name)),
    },
    Reader {
        names: &["sort-object", "sort"],
        switches: &["-descending", "-unique"],
        flags: &[("-property", Name)],
        values: Some((Name, Name)),
    },
    Reader {
        names: &["measure-object", "measure"],
        switches: &["-line", "-word", "-character"],
        flags: &[],
        values: None,
    },
    Reader {
        names: &["select-string", "sls"],
        switches: &["-simplematch", "-casesensitive", "-list", "-allmatches", "-notmatch"],
        flags: &[("-pattern", Text), ("-context", Number)],
        values: Some((Text, Name)),
    },
];

impl Reader {
    /// Each value, with what it has to be. Nothing if there is something that it does not know.
    fn asked<'a>(&self, words: &'a [Token]) -> Option<Vec<(Takes, &'a str)>> {
        // PowerShell takes a flag in any case, and `rg` and `git` do not: there, -C and -c differ.
        let exact = matches!(self.names, ["rg"] | ["status", ..]);
        let same = |a: &str, b: &str| a == b || (!exact && a.eq_ignore_ascii_case(b));
        // With the pattern behind its flag, what goes loose is a place from the first one.
        let is_pattern =
            |w: &Token| matches!(w, Token::Word { text, quoted: false } if same(text, "-pattern"));
        let mut is_first = !words.iter().any(is_pattern);
        let (mut all, mut words) = (Vec::new(), words.iter());
        while let Some(Token::Word { text, quoted }) = words.next() {
            // PowerShell takes a quoted "-x" as a value. For a program, it is one more flag.
            if text.starts_with('-') && (exact || !quoted) {
                if self.switches.iter().any(|s| same(text, s)) {
                    continue;
                }
                let (_, takes) = self.flags.iter().find(|(name, _)| same(text, name))?;
                let Some(Token::Word { text: value, .. }) = words.next() else { return None };
                if value.starts_with('-') {
                    return None;
                }
                all.push((*takes, value.as_str()));
            } else {
                let (first, rest) = self.values?;
                all.push((if is_first { first } else { rest }, text.as_str()));
                is_first = false;
            }
        }
        Some(all)
    }

    fn reads(&self, words: &[Token], place: &dyn Fn(Takes, &str) -> bool) -> bool {
        let fits = |takes: Takes, text: &str| match takes {
            Text => true,
            Place => place(takes, text),
            Revision => match text.split_once(':') {
                // One letter is a drive, and that is a place.
                Some((commit, path)) if commit.len() > 1 => {
                    place(takes, commit) && place(takes, path)
                }
                _ => place(takes, text),
            },
            Number => text.chars().all(|c| c.is_ascii_digit()),
            Name => text.chars().all(|c| c.is_ascii_alphanumeric()),
        };
        self.asked(words).is_some_and(|all| all.into_iter().all(|(takes, text)| fits(takes, text)))
    }
}

/// Another computer, with any mix of the two bars that Windows takes.
fn is_network(path: &str) -> bool {
    path.len() > 1 && path.bytes().take(2).all(|b| matches!(b, b'\\' | b'/'))
}

/// Another computer, `env:` or `cert:`, or the folder of the person, that PowerShell opens.
fn is_odd(path: &str) -> bool {
    let bytes = path.as_bytes();
    let has_drive = bytes.len() > 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':';
    let rest = if has_drive { &path[2..] } else { path };
    let is_other = rest.contains(':') || path.starts_with('~') || is_network(path);
    path.is_empty() || is_other || (has_drive && !rest.starts_with(['\\', '/']))
}

/// Whether a path stays in the copy, also when a link on its way leads somewhere else.
pub(super) fn is_inside(copy: &Path, from: &Path, path: &str) -> bool {
    // Before the disk is touched: only looking for another computer already says who asks.
    if is_odd(path) || is_network(&from.to_string_lossy()) {
        return false;
    }
    let mut whole = PathBuf::new();
    for part in from.join(path).components() {
        match part {
            Component::ParentDir if !whole.pop() => return false,
            Component::ParentDir | Component::CurDir => {}
            part => whole.push(part),
        }
    }
    let has_pattern = |p: &Path| p.to_string_lossy().contains(['*', '?']);
    if whole.file_name().is_some_and(|n| has_pattern(Path::new(n))) {
        whole.pop();
    }
    if has_pattern(&whole) {
        return false;
    }
    // What does not exist is as safe as the nearest folder that does.
    let real = whole.ancestors().find_map(|p| p.canonicalize().ok());
    real.zip(copy.canonicalize().ok()).is_some_and(|(real, copy)| real.starts_with(copy))
}

/// What a task can read without asking: its copy, and the folders it was given.
pub(super) struct Reach<'a> {
    pub copy: &'a Path,
    /// The skills of its agent, and what the person attached. By their real names at the start.
    pub given: &'a [PathBuf],
    /// Where the command would run.
    pub from: &'a Path,
}

impl Reach<'_> {
    fn has(&self, takes: Takes, path: &str) -> bool {
        // Never for git: given a file that is not of the copy, it looks at other repositories.
        let given = self.given.iter().filter(|_| takes == Place);
        // Changed for a link, what it leads to is not what the person gave it.
        let given = given.filter(|s| s.canonicalize().is_ok_and(|real| real == **s));
        // PowerShell takes "[" as a pattern, which could be hiding a link.
        !path.contains('[')
            && std::iter::once(self.copy)
                .chain(given.map(PathBuf::as_path))
                .any(|folder| is_inside(folder, self.from, path))
    }
}

/// True for a command line that does nothing but read files that the task has.
pub(super) fn only_reads(line: &str, reach: &Reach, with_git: bool) -> bool {
    // A shell that the agent could have left in its copy is not the one of Windows.
    let is_own =
        |words: Vec<String>| words.first().is_none_or(|p| is_inside(reach.copy, reach.from, p));
    script(line).is_some_and(|s| is_plain_read(&s, reach, with_git))
        && !split(line).is_none_or(is_own)
}

fn is_plain_read(script: &str, reach: &Reach, with_git: bool) -> bool {
    if !is_inside(reach.copy, reach.from, ".") {
        return false;
    }
    let Some(all) = tokens(script) else { return false };
    let place = |takes: Takes, path: &str| reach.has(takes, path);
    all.split(|t| *t == Token::End).all(|statement| {
        let mut commands = statement.split(|t| *t == Token::Pipe).enumerate();
        commands.all(|(i, command)| {
            reader_of(command, i == 0, with_git).is_some_and(|(r, rest)| r.reads(rest, &place))
        })
    })
}

/// Who would run a command, and what it is given. The first of a line opens what the rest get.
fn reader_of(
    command: &[Token],
    is_first: bool,
    with_git: bool,
) -> Option<(&'static Reader, &[Token])> {
    let [Token::Word { text: name, quoted: false }, rest @ ..] = command else { return None };
    let name = name.to_lowercase();
    let says = |flags: &[&str]| {
        rest.iter().any(|t| matches!(t, Token::Word { text, .. } if flags.contains(&&**text)))
    };
    match (name.as_str(), rest) {
        ("git", [Token::Word { text, quoted: false }, rest @ ..]) if is_first && with_git => {
            GIT.names.contains(&text.as_str()).then_some((&GIT, rest))
        }
        ("rg", rest) if is_first && says(&["--files", "-e", "--regexp"]) => Some((&RG_FILES, rest)),
        (name, rest) => {
            let known = if is_first { SOURCES } else { FILTERS };
            Some((known.iter().find(|r| r.names.contains(&name))?, rest))
        }
    }
}

/// What it only looks at, by its words alone: its copy may be gone. Empty when it is a command.
pub(super) fn looked_at(line: &str, from: &str, copy: &str, agent: &str) -> Vec<(Verb, String)> {
    let all = script(line).and_then(|s| tokens(&s)).unwrap_or_default();
    let of_a_skill = |path: &str| {
        name_inside(agent, from, path).filter(|n| !agent.is_empty() && n.starts_with("skills/"))
    };
    let name = |path: &str| name_inside(copy, from, path).or_else(|| of_a_skill(path));
    let place = |_: Takes, path: &str| name(path).is_some();
    let look = |statement: &[Token]| {
        let mut commands = statement.split(|t| *t == Token::Pipe);
        let (reader, rest) = reader_of(commands.next()?, true, false)?;
        let given = reader.asked(rest).filter(|_| reader.reads(rest, &place))?;
        let is_plain = commands
            .all(|c| reader_of(c, false, false).is_some_and(|(r, rest)| r.reads(rest, &place)));
        let places = || given.iter().filter(|(takes, _)| *takes == Place).map(|(_, path)| *path);
        Some(match reader.names[0] {
            _ if !is_plain => return None,
            // Between two files, it only says which one comes next.
            "write-output" => Vec::new(),
            "get-content" if !places().any(|path| path.contains(['*', '?'])) => {
                places().filter_map(name).map(|name| (Verb::Read, name)).collect()
            }
            "get-location" => return None,
            _ => vec![(Verb::Search, words(statement))],
        })
    };
    let looks: Option<Vec<_>> = all.split(|t| *t == Token::End).map(look).collect();
    looks.unwrap_or_default().concat()
}

/// The words of a command, one after another.
fn words(command: &[Token]) -> String {
    let word = |t: &Token| match t {
        Token::Word { text, quoted: true } => format!("'{text}'"),
        Token::Word { text, .. } => text.clone(),
        Token::Pipe => "|".into(),
        Token::End => ";".into(),
    };
    command.iter().map(word).collect::<Vec<_>>().join(" ")
}

/// How a file of the copy is called in it. Nothing for one that is not of it.
fn name_inside(copy: &str, from: &str, path: &str) -> Option<String> {
    if path.contains('[') || is_odd(path) {
        return None;
    }
    let plain = |p: &str| p.replace('\\', "/");
    let path = plain(path);
    let is_whole = path.starts_with('/') || path.contains(':');
    let whole = if is_whole { path } else { format!("{}/{path}", plain(from)) };
    let mut parts = Vec::new();
    for (i, part) in whole.split('/').enumerate() {
        match part {
            ".." => drop(parts.pop()),
            "" | "." if i > 0 => {}
            part => parts.push(part),
        }
    }
    let whole = parts.join("/");
    Some(relative_path(copy, &whole)).filter(|name| *name != whole)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::TestFolder;
    use std::fs;

    const SHELL: &str = r#""C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe""#;

    /// A copy with a file in it, next to something that is not its business.
    fn copy() -> (TestFolder, PathBuf) {
        let place = TestFolder::new();
        let copy = place.join("copy");
        fs::create_dir_all(copy.join("src")).unwrap();
        fs::write(copy.join("src/cart.ts"), "").unwrap();
        fs::write(place.join("secret.txt"), "").unwrap();
        (place, copy)
    }

    fn reads(script: &str, from: &Path, copy: &Path) -> bool {
        is_plain_read(script, &Reach { copy, given: &[], from }, true)
    }

    fn alone(line: &str, copy: &Path) -> bool {
        only_reads(line, &Reach { copy, given: &[], from: copy }, true)
    }

    #[test]
    #[cfg(unix)]
    fn out_of_windows_its_shell_is_one_more_file_and_is_shown_as_it_is() {
        let (_place, copy) = copy();
        let shell = "C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe";
        for shell in [shell, SHELL, "/bin/bash"] {
            let line = format!("{shell} -Command 'rg --files'");
            assert_eq!(script(&line), None, "{shell}");
            assert!(!alone(&line, &copy), "{shell}");
        }
    }

    #[test]
    #[cfg(windows)]
    fn the_person_reads_what_runs_and_not_the_shell() {
        let of = |rest: &str| script(&format!("{SHELL} {rest}"));
        assert_eq!(of("-Command 'rg --files'").unwrap(), "rg --files");
        let quoted = r#"-Command "git commit -m \"Add note\"; Get-Content src\\a.ts""#;
        assert_eq!(of(quoted).unwrap(), r#"git commit -m "Add note"; Get-Content src\a.ts"#);
        assert_eq!(of("-NoProfile -Command 'node --test'").unwrap(), "node --test");
        // Anything else is shown whole, as it came.
        for odd in ["-EncodedCommand abc", "-Command a b", "-File x.ps1", "-Command 'open"] {
            assert_eq!(of(odd), None, "{odd}");
        }
        assert_eq!(script("cmd.exe /c dir"), None);
        // One that is not of Windows is shown: it can be anything with that name.
        for own in ["C:/copy/powershell.exe", "powershell.exe", "C:/Windows/../copy/pwsh.exe"] {
            assert_eq!(script(&format!("{own} -Command 'npm test'")), None, "{own}");
        }
    }

    #[test]
    fn plain_readings_of_the_copy_do_not_wait() {
        let (_place, copy) = copy();
        for s in [
            "rg --files",
            "Get-ChildItem -Recurse -File | Select-Object -ExpandProperty FullName",
            r"Get-Content src\cart.ts; Get-Content src\cart.test.ts; Get-Content README.md",
            "get-content -Raw -LiteralPath 'src/cart.ts'",
            "Get-Content src/cart.ts -TotalCount 40",
            "Get-ChildItem -Path src -Filter *.ts -Recurse",
            "Select-String -Path src/*.ts -Pattern 'total(' -SimpleMatch",
            "rg -n -C 3 'total|sum' src",
            "rg -n -g '*.ts' -e total src",
            "git status --short",
            "git diff --stat; git log --oneline -n 5",
            "git show main src/cart.ts",
            "git diff; git show HEAD:src/cart.mjs; git log -1 --oneline",
            "Write-Output '--- cart'; Get-Content src/cart.ts",
            "Get-Content src/cart.ts | Select-String 'a' | Select-Object -First 5",
            "Get-Content 'src/envío.ts'",
        ] {
            assert!(reads(s, &copy, &copy), "{s}");
        }
        // Quoted: the folder of the tests can be a short name of Windows, as "RUNNER~1".
        let whole = format!("Get-Content '{}'", copy.join("src/cart.ts").display());
        assert!(reads(&whole, &copy, &copy));
        assert!(tokens(r"Get-Content C:\shop\src\cart.ts").is_some());
        assert!(reads("Get-Content ../README.md", &copy.join("src"), &copy));
        // An edit names its file as it is: there, a bracket is only a letter.
        assert!(is_inside(&copy, &copy, "app/[id]/page.tsx"));
    }

    #[test]
    #[cfg(windows)]
    fn whatever_could_do_something_else_waits() {
        let (_place, copy) = copy();
        for s in [
            "",
            "node --test",
            "Set-Content a.txt hi",
            "Remove-Item src",
            "Get-Content a.ts > b.ts",
            "Get-Content a.ts | Set-Content b.ts",
            "Get-Content a.ts | Out-File b.ts",
            "Get-Content a.ts; Remove-Item a.ts",
            "Get-Content a.ts\nRemove-Item a.ts",
            "Get-Content a.ts & Remove-Item a.ts",
            "Get-Content a.ts || Remove-Item a.ts",
            "Get-Content (Remove-Item a.ts)",
            "Get-Content $(Remove-Item a.ts)",
            "Get-Content \"$(Remove-Item a.ts)\"",
            "Get-Content $env:USERPROFILE",
            "Get-Content `\nx",
            "Get-ChildItem | ForEach-Object { Remove-Item $_ }",
            "Get-ChildItem | % Delete",
            "Get-ChildItem | Get-Content",
            "Get-Content a.ts -Wait",
            "Get-Content a.ts -OutVariable x",
            ". ./run.ps1",
            "./rg.exe --files",
            "'rg' --files",
            "rg --pre=run.bat x",
            "rg --pre run.bat x",
            "rg -z x",
            "rg 'a\\' ' --pre=run.bat x'",
            "rg 'a\"b' src",
            "rg \u{2018}a\u{2019} src",
            "rg x \u{2013}\u{2013}pre=run.bat",
            "rg -c -C",
            "git commit -m x",
            "git show HEAD:../../secret.txt",
            "git show c:/secret.txt",
            "Get-Content HEAD:src/cart.ts",
            "git diff --output=a.ts",
            "git diff --ext-diff",
            "git -c core.pager=run.bat log",
            "git branch new",
            "git checkout .",
            "git 'status'",
            "Select-Object -First 1",
            "Get-Content '[s]rc/cart.ts'",
            "Select-String -Pattern KEY ../secret.txt",
            "Select-String ../secret.txt -Pattern KEY",
            "Get-ChildItem | Select-String -Pattern KEY ../secret.txt",
        ] {
            assert!(!reads(s, &copy, &copy), "{s:?}");
        }
    }

    #[test]
    #[cfg(windows)]
    fn what_is_not_of_the_copy_waits_too() {
        let (place, copy) = copy();
        for path in [
            "../secret.txt",
            r"src\..\..\secret.txt",
            r"C:\Users\ana\.ssh\id_rsa",
            "C:secret.txt",
            "/Windows/win.ini",
            r"\\server\share\a.txt",
            "//server/share/a.txt",
            "env:PATH",
            "cert:",
            "src/cart.ts:hidden",
            "~/.ssh/id_rsa",
            "~",
            r"/\server\share\a.txt",
            r"\/server/share/a.txt",
            "*/../../secret.txt",
            "../*",
        ] {
            assert!(!is_inside(&copy, &copy, path), "{path}");
            assert!(!reads(&format!("Get-Content '{path}'"), &copy, &copy), "{path}");
            // For git, what goes before a ":" is a commit, and it reads nothing else.
            let is_commit = path.find(':').is_some_and(|at| at > 1);
            let compared = format!("git diff '{path}' src");
            assert!(is_commit || !reads(&compared, &copy, &copy), "{compared}");
        }
        for from in [r"\\server\share", "//server/share"] {
            let before = std::time::Instant::now();
            assert!(!reads("rg --files", Path::new(from), &copy));
            assert!(before.elapsed().as_millis() < 100, "it went to look for {from}");
        }
        for s in ["Get-Content secret.txt", "rg --files", "Get-ChildItem"] {
            assert!(!reads(s, &place, &copy), "{s} from outside");
        }
        // A folder of the copy that is really another one.
        let mut link = std::process::Command::new("cmd");
        link.args(["/c", "mklink", "/J"]).args([&copy.join("link"), &*place]);
        let made = link.output().unwrap();
        assert!(made.status.success());
        assert!(!reads("Get-Content link/secret.txt", &copy, &copy));
    }

    #[test]
    fn with_an_agent_its_skills_are_read_too_and_nothing_next_to_them() {
        let (place, copy) = copy();
        let crew = place.join("crew");
        let skills = crew.join("skills");
        fs::create_dir_all(skills.join("post")).unwrap();
        fs::create_dir_all(crew.join("hooks")).unwrap();
        fs::write(skills.join("post/SKILL.md"), "").unwrap();
        let of = |path: &str| crew.join(path).display().to_string();
        let reads_from = |from: &Path, skills: Option<PathBuf>, script: &str| {
            let given: Vec<_> = skills.iter().filter_map(|s| s.canonicalize().ok()).collect();
            is_plain_read(script, &Reach { copy: &copy, given: &given, from }, true)
        };
        let reads = |script: &str| reads_from(&copy, Some(skills.clone()), script);
        let (post, all) = (of("skills/post/SKILL.md"), of("skills"));
        for s in [
            format!("Get-Content -Raw -LiteralPath '{post}'"),
            format!("Get-Content '{post}'; Get-Content src/cart.ts"),
            format!("Get-ChildItem -Recurse '{all}'"),
            format!("rg --files '{all}'"),
            format!("Select-String -Path '{post}' -Pattern title"),
        ] {
            assert!(reads(&s), "{s}");
            assert!(!reads_from(&copy, None, &s), "a task without an agent: {s}");
        }
        for path in ["", "hooks", "instructions.md", "skills/../hooks", "skills.old/a.md", "skill*"]
        {
            assert!(!reads(&format!("Get-ChildItem '{}'", of(path))), "{path}");
        }
        for s in [
            format!("Set-Content '{post}' x"),
            format!("Get-Content '{post}' | Out-File a.md"),
            // It looks for a repository above, and what it runs there nobody saw.
            format!("git status '{all}'"),
            format!("git diff '{post}' src/cart.ts"),
            format!("git show 'HEAD:{post}'"),
        ] {
            assert!(!reads(&s), "{s}");
        }
        assert!(!reads_from(&skills, Some(skills.clone()), "rg --files"), "from outside its copy");
        assert!(!reads_from(&copy, Some(crew.join("gone")), &format!("rg --files '{all}'")));
    }

    #[test]
    #[cfg(windows)]
    fn skills_that_became_a_link_are_no_longer_those_it_was_given() {
        let (place, copy) = copy();
        let skills = place.join("crew/skills");
        fs::create_dir_all(&skills).unwrap();
        let given = [skills.canonicalize().unwrap()];
        let reach = Reach { copy: &copy, given: &given, from: &copy };
        let secret = format!("Get-Content '{}'", skills.join("secret.txt").display());
        assert!(is_plain_read(&secret, &reach, true), "a file that is not there yet");
        fs::remove_dir(&skills).unwrap();
        let link = skills.display().to_string().replace('/', "\\");
        let mut make = std::process::Command::new("cmd");
        make.args(["/c", "mklink", "/J", &link]).arg(&*place);
        assert!(make.output().unwrap().status.success());
        assert!(!is_plain_read(&secret, &reach, true), "it reads whatever the link leads to");
        fs::remove_dir(&skills).unwrap();
    }

    #[test]
    #[cfg(windows)]
    fn a_reading_is_told_by_its_files_also_when_its_copy_is_gone() {
        let told = |script: &str| {
            looked_at(
                &format!("{SHELL} -Command \"{script}\""),
                r"C:\gone\src",
                r"C:\gone",
                r"C:\crew",
            )
        };
        let read = |name: &str| (Verb::Read, name.to_owned());
        let searched = |text: &str| (Verb::Search, text.to_owned());
        for (script, expected) in [
            (r"Get-Content cart.ts; gc ..\README.md", vec![read("src/cart.ts"), read("README.md")]),
            (r"Get-Content -Raw 'c:\Gone\src\cart.ts'", vec![read("src/cart.ts")]),
            ("cat a.ts, b.ts | Select-Object -First 5", vec![read("src/a.ts"), read("src/b.ts")]),
            ("Write-Output '--- cart'; Get-Content cart.ts", vec![read("src/cart.ts")]),
            ("Get-Content app/[id].ts", vec![]),
            (r"Get-Content C:\crew\skills\post\SKILL.md", vec![read("skills/post/SKILL.md")]),
            (r"Get-Content C:\crew\hooks\hooks.json", vec![]),
            ("Get-Content *.ts", vec![searched("Get-Content *.ts")]),
            ("rg -n 'total|sum' .", vec![searched("rg -n 'total|sum' .")]),
            (
                "gci -File | sort Name; Get-Content cart.ts",
                vec![searched("gci -File | sort Name"), read("src/cart.ts")],
            ),
            // What it says is a command, or is not of its copy, is shown as it came.
            ("git status --short; Get-Content cart.ts", vec![]),
            ("Get-Content cart.ts | Set-Content b.ts", vec![]),
            ("Get-Content ../../secret.txt", vec![]),
            ("Get-Content C:/Users/ana/.ssh/id_rsa", vec![]),
            ("Get-Content ~/.ssh/id_rsa", vec![]),
            ("Get-Location", vec![]),
            ("node --test", vec![]),
        ] {
            assert_eq!(told(script), expected, "{script}");
        }
        assert_eq!(looked_at("./powershell.exe -Command 'rg x'", r"C:\gone", r"C:\gone", ""), []);
    }

    #[test]
    fn a_shell_that_comes_from_the_copy_is_not_trusted() {
        let (_place, copy) = copy();
        let of_the_system = format!("{SHELL} -Command 'rg --files'");
        assert_eq!(alone(&of_the_system, &copy), cfg!(windows));
        let own = copy.join("powershell.exe").display().to_string().replace('\\', "/");
        assert!(!alone(&format!("{own} -Command 'rg --files'"), &copy));
        assert!(!alone("powershell.exe -Command 'rg --files'", &copy));
    }
}
