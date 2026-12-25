//! What Linux and macOS do in their own way when Lacrax opens a program.

use std::{
    env,
    ffi::OsStr,
    fs::OpenOptions,
    io::{self, IsTerminal, Read, Write},
    os::unix::{fs::OpenOptionsExt, process::CommandExt},
    path::Path,
    process::{Child, Command, Stdio},
    thread,
    time::{Duration, Instant},
};

/// What a slow terminal may take from the start of Lacrax.
const PATIENCE: Duration = Duration::from_secs(3);
const MARK: &str = "<lacrax>";

/// In a session of its own: what closes Lacrax, or the terminal it came from, does not reach it.
pub(crate) fn own_session(c: &mut Command) -> &mut Command {
    // SAFETY: setsid is one of the few things that can be called between fork and exec.
    unsafe {
        c.pre_exec(|| match libc::setsid() {
            -1 => Err(io::Error::last_os_error()),
            _ => Ok(()),
        })
    }
}

/// Whoever opens a program has to hear its end. Until then it stays as a process, already dead.
pub(crate) fn see_off(mut child: Child) {
    thread::spawn(move || child.wait());
}

/// The desktop opens Lacrax without the PATH that the person gave to their terminal.
pub(crate) fn learn_path() {
    if io::stdin().is_terminal() {
        return;
    }
    if let Some(path) = env::var_os("SHELL").and_then(|shell| path_of(&shell)) {
        // SAFETY: it is the first thing that runs, and nobody else is reading them yet.
        unsafe { env::set_var("PATH", path) };
    }
}

fn path_of(shell: &OsStr) -> Option<String> {
    let mut c = Command::new(shell);
    // Between marks: what it says when it opens goes out too.
    c.args(["-ilc", &format!("echo '{MARK}'; printenv PATH; echo '{MARK}'")]);
    c.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null());
    let mut child = own_session(&mut c).spawn().ok()?;
    let until = Instant::now() + PATIENCE;
    while child.try_wait().ok()?.is_none() {
        if Instant::now() > until {
            // SAFETY: only a signal, for the group that starts with it and holds what it opened.
            unsafe { libc::kill(-(child.id() as i32), libc::SIGKILL) };
            see_off(child);
            return None;
        }
        thread::sleep(Duration::from_millis(10));
    }
    let mut said = String::new();
    child.stdout?.read_to_string(&mut said).ok()?;
    let path = said.split(MARK).nth(1)?.trim();
    path.starts_with('/').then(|| path.to_owned())
}

/// Each terminal, and what goes before the program it opens. The first is the one of the person.
#[cfg(target_os = "linux")]
const TERMINALS: [(&str, &str); 9] = [
    ("xdg-terminal-exec", ""),
    ("x-terminal-emulator", "-e"),
    ("gnome-terminal", "--"),
    ("ptyxis", "--"),
    ("kgx", "--"),
    ("konsole", "-e"),
    ("xfce4-terminal", "-x"),
    ("alacritty", "-e"),
    ("xterm", "-e"),
];
/// A Mac knows by itself which one opens a ".command".
#[cfg(target_os = "macos")]
const TERMINALS: [(&str, &str); 1] = [("open", "")];

pub(super) fn open_terminal(c: &Command) -> io::Result<()> {
    let file = env::temp_dir().join(format!("lacrax-{}.command", uuid::Uuid::new_v4()));
    write_script(&file, c)?;
    for (terminal, flag) in TERMINALS {
        let mut c = Command::new(terminal);
        c.args(Some(flag).filter(|f| !f.is_empty())).arg(&file);
        c.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        match own_session(&mut c).spawn() {
            Ok(child) => {
                see_off(child);
                return Ok(());
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => {}
            Err(e) => return Err(e),
        }
    }
    let _ = std::fs::remove_file(file);
    Err(io::Error::new(io::ErrorKind::NotFound, "no terminal was found"))
}

/// In a file, which every terminal opens the same way, and which goes away as soon as it starts.
fn write_script(file: &Path, c: &Command) -> io::Result<()> {
    let quote = |text: &OsStr| format!("'{}'", text.to_string_lossy().replace('\'', r"'\''"));
    let mut script = String::from("#!/bin/sh\nrm -f -- \"$0\"\n");
    if let Some(folder) = c.get_current_dir() {
        script += &format!("cd {} || exit\n", quote(folder.as_os_str()));
    }
    script += "exec env";
    // What goes away, first: after a value, `env` takes anything else for the program.
    for (name, _) in c.get_envs().filter(|(_, value)| value.is_none()) {
        script += &format!(" -u {}", quote(name));
    }
    for (name, value) in c.get_envs().filter_map(|(name, value)| Some((name, value?))) {
        script += &format!(" {}={}", quote(name), quote(value));
    }
    for word in [c.get_program()].into_iter().chain(c.get_args()) {
        script += &format!(" {}", quote(word));
    }
    // Only for the person, and never over a file that was already there: others can write here.
    let mut file = OpenOptions::new().write(true).create_new(true).mode(0o700).open(file)?;
    file.write_all((script + "\n").as_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::common::{TestFolder, make_home};
    use std::{fs, os::unix::fs::PermissionsExt};

    /// A shell that says or does something of its own before it obeys.
    fn shell(folder: &Path, first: &str) -> std::path::PathBuf {
        let file = folder.join("shell");
        // Not written from here: another test, opening a program meanwhile, would keep it busy.
        let script = format!("#!/bin/sh\n{first}\nshift\neval \"$1\"\n");
        let mut c = Command::new("sh");
        c.args(["-c", "cat > \"$0\" && chmod 700 \"$0\""]).arg(&file).stdin(Stdio::piped());
        let mut child = c.spawn().unwrap();
        child.stdin.take().unwrap().write_all(script.as_bytes()).unwrap();
        assert!(child.wait().unwrap().success());
        file
    }

    #[test]
    fn the_path_of_the_terminal_is_learned_whatever_else_it_says() {
        let folder = TestFolder::new();
        let of = |first: &str| path_of(shell(&folder, first).as_os_str());
        let greets = "echo Welcome /usr/games; PATH=\"/opt/my tools:$PATH\"; export PATH";
        assert!(of(greets).unwrap().starts_with("/opt/my tools:/"), "{:?}", of(greets));
        assert_eq!(of("exit 1"), None);
        let before = Instant::now();
        assert_eq!(of("sleep 60"), None);
        assert!(before.elapsed() < PATIENCE * 2, "Lacrax would not open");
        assert_eq!(path_of(OsStr::new("/nowhere/shell")), None);
    }

    #[test]
    fn the_folder_of_lacrax_is_known_by_its_real_name() {
        let folder = TestFolder::new();
        let real = folder.canonicalize().unwrap().join("real");
        fs::create_dir(&real).unwrap();
        std::os::unix::fs::symlink(&real, folder.join("link")).unwrap();
        assert_eq!(make_home(folder.join("link/home")), real.join("home"));
        let impossible = Path::new("/dev/null/home").to_path_buf();
        assert_eq!(make_home(impossible.clone()), impossible);
    }

    #[test]
    fn a_terminal_gets_the_program_as_it_was_going_to_open() {
        let folder = TestFolder::new();
        let place = folder.join("it's $HOME");
        fs::create_dir(&place).unwrap();
        let mut c = Command::new("sh");
        c.args([
            "-c",
            "printf '%s|' \"$PWD\" \"$ADDED\" \"$TAKEN\" \"$@\"",
            "sh",
            "a 'b'",
            "$(id)",
        ])
        .current_dir(&place)
        .env("ADDED", "yes, \"it\" is")
        .env_remove("TAKEN");
        let file = folder.join("sign-in.command");
        write_script(&file, &c).unwrap();
        assert_eq!(file.metadata().unwrap().permissions().mode() & 0o777, 0o700);
        assert!(write_script(&file, &c).is_err(), "it wrote over what was there");
        let said = Command::new("sh").arg(&file).env("TAKEN", "still here").output().unwrap();
        let said = String::from_utf8(said.stdout).unwrap();
        let place = place.canonicalize().unwrap();
        assert!(said.ends_with("it's $HOME|yes, \"it\" is||a 'b'|$(id)|"), "{said}");
        assert!(Path::new(said.split('|').next().unwrap()).canonicalize().unwrap() == place);
        assert!(!file.exists());
    }
}
