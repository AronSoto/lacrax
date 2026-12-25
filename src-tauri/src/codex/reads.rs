//! Codex reads with commands: those that plainly read the copy do not wait, and any doubt does.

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
pub fn script(line: &str) -> Option<String> {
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
    fn reads(&self, words: &[Token], place: &dyn Fn(&str) -> bool) -> bool {
        let fits = |takes: Takes, text: &str| match takes {
            Text => true,
            Place => place(text),
            Revision => match text.split_once(':') {
                // One letter is a drive, and that is a place.
                Some((commit, path)) if commit.len() > 1 => place(commit) && place(path),
                _ => place(text),
            },
            Number => text.chars().all(|c| c.is_ascii_digit()),
            Name => text.chars().all(|c| c.is_ascii_alphanumeric()),
        };
        // PowerShell takes a flag in any case, and `rg` and `git` do not: there, -C and -c differ.
        let exact = matches!(self.names, ["rg"] | ["status", ..]);
        let same = |a: &str, b: &str| a == b || (!exact && a.eq_ignore_ascii_case(b));
        // With the pattern behind its flag, what goes loose is a place from the first one.
        let is_pattern =
            |w: &Token| matches!(w, Token::Word { text, quoted: false } if same(text, "-pattern"));
        let (mut loose, mut words) = (words.iter().any(is_pattern) as usize, words.iter());
        while let Some(Token::Word { text, quoted }) = words.next() {
            // PowerShell takes a quoted "-x" as a value. For a program, it is one more flag.
            if text.starts_with('-') && (exact || !quoted) {
                if self.switches.iter().any(|s| same(text, s)) {
                    continue;
                }
                let flag = self.flags.iter().find(|(name, _)| same(text, name));
                let (Some((_, takes)), Some(Token::Word { text: value, .. })) =
                    (flag, words.next())
                else {
                    return false;
                };
                if value.starts_with('-') || !fits(*takes, value) {
                    return false;
                }
            } else {
                let Some((first, rest)) = self.values else { return false };
                if !fits(if loose == 0 { first } else { rest }, text) {
                    return false;
                }
                loose += 1;
            }
        }
        true
    }
}

/// Another computer, with any mix of the two bars that Windows takes.
fn is_network(path: &str) -> bool {
    path.len() > 1 && path.bytes().take(2).all(|b| matches!(b, b'\\' | b'/'))
}

/// Whether a path stays in the copy, also when a link on its way leads somewhere else.
pub fn is_inside(copy: &Path, from: &Path, path: &str) -> bool {
    let bytes = path.as_bytes();
    let has_drive = bytes.len() > 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':';
    let rest = if has_drive { &path[2..] } else { path };
    // Another computer, `env:` or `cert:`, or the folder of the person, that PowerShell opens.
    let is_odd = rest.contains(':') || path.starts_with('~') || is_network(path);
    // Before the disk is touched: only looking for another computer already says who asks.
    let is_far = is_network(&from.to_string_lossy());
    if path.is_empty() || is_far || is_odd || (has_drive && !rest.starts_with(['\\', '/'])) {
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

/// True for a command line that does nothing but read files of the copy.
pub fn only_reads(line: &str, from: &Path, copy: &Path, with_git: bool) -> bool {
    // A shell that the agent could have left in its copy is not the one of Windows.
    let is_own = |words: Vec<String>| words.first().is_none_or(|p| is_inside(copy, from, p));
    script(line).is_some_and(|s| is_plain_read(&s, from, copy, with_git))
        && !split(line).is_none_or(is_own)
}

fn is_plain_read(script: &str, from: &Path, copy: &Path, with_git: bool) -> bool {
    if !is_inside(copy, from, ".") {
        return false;
    }
    let Some(all) = tokens(script) else { return false };
    // PowerShell takes "[" as a pattern, which could be hiding a link.
    let place = |path: &str| !path.contains('[') && is_inside(copy, from, path);
    all.split(|t| *t == Token::End).all(|statement| {
        statement.split(|t| *t == Token::Pipe).enumerate().all(|(i, command)| {
            let [Token::Word { text: name, quoted: false }, rest @ ..] = command else {
                return false;
            };
            let name = name.to_lowercase();
            let says = |flags: &[&str]| {
                rest.iter()
                    .any(|t| matches!(t, Token::Word { text, .. } if flags.contains(&&**text)))
            };
            match (name.as_str(), rest) {
                ("git", [Token::Word { text, quoted: false }, rest @ ..]) if i == 0 && with_git => {
                    GIT.names.contains(&text.as_str()) && GIT.reads(rest, &place)
                }
                ("rg", rest) if i == 0 && says(&["--files", "-e", "--regexp"]) => {
                    RG_FILES.reads(rest, &place)
                }
                (name, rest) => {
                    let known = if i == 0 { SOURCES } else { FILTERS };
                    known.iter().any(|r| r.names.contains(&name) && r.reads(rest, &place))
                }
            }
        })
    })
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
        is_plain_read(script, from, copy, true)
    }

    #[test]
    #[cfg(unix)]
    fn out_of_windows_its_shell_is_one_more_file_and_is_shown_as_it_is() {
        let (_place, copy) = copy();
        let shell = "C:/Windows/System32/WindowsPowerShell/v1.0/powershell.exe";
        for shell in [shell, SHELL, "/bin/bash"] {
            let line = format!("{shell} -Command 'rg --files'");
            assert_eq!(script(&line), None, "{shell}");
            assert!(!only_reads(&line, &copy, &copy, true), "{shell}");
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
    fn a_shell_that_comes_from_the_copy_is_not_trusted() {
        let (_place, copy) = copy();
        let of_the_system = format!("{SHELL} -Command 'rg --files'");
        assert_eq!(only_reads(&of_the_system, &copy, &copy, true), cfg!(windows));
        let own = copy.join("powershell.exe").display().to_string().replace('\\', "/");
        assert!(!only_reads(&format!("{own} -Command 'rg --files'"), &copy, &copy, true));
        assert!(!only_reads("powershell.exe -Command 'rg --files'", &copy, &copy, true));
    }
}
