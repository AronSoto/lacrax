//! The hook leaves its request on disk and waits. Any failure or silence ends in "denied".

use crate::{Res, claude::relative_path};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
    thread::sleep,
    time::{Duration, Instant},
};
use uuid::Uuid;

#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
pub struct PermissionRequest {
    pub id: String,
    pub tool: String,
    pub title: String,
    /// What is being approved, whole: a command, a change or an address.
    pub code: String,
    pub detail: String,
    /// Only for commands: lets this exact one be remembered.
    pub command: Option<String>,
}

pub fn write_whole(path: &Path, text: &[u8]) -> Res<()> {
    // To a temporary file first: nobody reads a half-written one.
    let tmp = path.with_extension("tmp");
    fs::write(&tmp, text)
        .and_then(|_| fs::rename(&tmp, path))
        .map_err(|e| format!("No se pudo guardar {}: {e}", path.display()))
}

fn folder(run: &Path) -> PathBuf {
    run.join("permissions")
}

/// Entry point of the hook. Writes the decision to stdout.
pub fn hook(run: Option<&String>, seconds: Option<&String>) {
    let decision = match (run, seconds.and_then(|s| s.parse().ok())) {
        (Some(run), Some(secs)) => wait(Path::new(run), Duration::from_secs(secs)),
        _ => Err("faltan datos".into()),
    }
    .unwrap_or_else(
        |e| json!({"behavior": "deny", "message": format!("Lacrax no pudo pedir el permiso: {e}")}),
    );
    println!(
        "{}",
        json!({"hookSpecificOutput": {"hookEventName": "PermissionRequest", "decision": decision}})
    );
}

fn wait(run: &Path, deadline: Duration) -> Res<Value> {
    let mut text = String::new();
    std::io::stdin().read_to_string(&mut text).map_err(|e| e.to_string())?;
    let input: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    let (id, dir) = (Uuid::new_v4(), folder(run));
    write_whole(&dir.join(format!("{id}.request.json")), text.as_bytes())?;
    let response = dir.join(format!("{id}.response.json"));
    let started_at = Instant::now();
    loop {
        if response.exists() {
            let r: Value = fs::read(&response)
                .map_err(|e| e.to_string())
                .and_then(|b| serde_json::from_slice(&b).map_err(|e| e.to_string()))?;
            return Ok(if r["allow"] == true {
                json!({"behavior": "allow", "updatedInput": input["tool_input"]})
            } else {
                json!({"behavior": "deny", "message": r["message"].as_str().unwrap_or("La persona negó este permiso.")})
            });
        }
        if run.join("done").exists() {
            return Err("la tarea ya terminó".into());
        }
        if started_at.elapsed() >= deadline {
            return Ok(
                json!({"behavior": "deny", "message": "Nadie respondió a tiempo, así que el permiso se negó."}),
            );
        }
        sleep(Duration::from_millis(200));
    }
}

/// The oldest request without an answer.
pub fn pending(run: &Path, worktree: &Path) -> Option<PermissionRequest> {
    fs::read_dir(folder(run))
        .ok()?
        .flatten()
        .filter_map(|e| {
            let id = e.file_name().to_str()?.strip_suffix(".request.json")?.to_owned();
            let unanswered = !folder(run).join(format!("{id}.response.json")).exists();
            unanswered.then_some((e.metadata().and_then(|m| m.modified()).ok()?, id, e.path()))
        })
        .min()
        .and_then(|(_, id, path)| {
            let v: Value = serde_json::from_slice(&fs::read(path).ok()?).ok()?;
            Some(describe(
                id,
                v["tool_name"].as_str().unwrap_or("tool"),
                &v["tool_input"],
                worktree,
            ))
        })
}

pub fn answer(run: &Path, id: &str, allow: bool, message: Option<&str>) -> Res<()> {
    let id = Uuid::parse_str(id).map_err(|_| "Esa solicitud no es válida.".to_string())?;
    let dir = folder(run);
    if !dir.join(format!("{id}.request.json")).exists() {
        return Err("Esa solicitud ya no existe.".into());
    }
    let message = message.map(str::trim).filter(|m| !m.is_empty());
    let text = message.map(|m| format!("La persona negó este permiso y pide: {m}"));
    write_whole(
        &dir.join(format!("{id}.response.json")),
        json!({"allow": allow, "message": text}).to_string().as_bytes(),
    )
}

/// Lines of an edit, with what did not change as context.
fn diff_lines(before: &str, after: &str) -> String {
    let (a, b): (Vec<&str>, Vec<&str>) = (before.lines().collect(), after.lines().collect());
    // shared[i, j]: how many lines the rest of both have in common, in order.
    let width = b.len() + 1;
    // Computed on every round while it waits: a huge edit is shown as all out and all in.
    let comparable = a.len() * b.len() <= 1_000_000;
    let mut shared = vec![0u32; if comparable { (a.len() + 1) * width } else { 0 }];
    for i in (0..a.len()).rev().filter(|_| comparable) {
        for j in (0..b.len()).rev() {
            shared[i * width + j] = if a[i] == b[j] {
                shared[(i + 1) * width + j + 1] + 1
            } else {
                shared[(i + 1) * width + j].max(shared[i * width + j + 1])
            };
        }
    }
    let (mut i, mut j, mut lines) = (0, 0, Vec::with_capacity(a.len() + b.len()));
    while i < a.len() || j < b.len() {
        if comparable && i < a.len() && j < b.len() && a[i] == b[j] {
            lines.push(format!("  {}", a[i]));
            (i, j) = (i + 1, j + 1);
        } else if i < a.len()
            && (j == b.len()
                || !comparable
                || shared[(i + 1) * width + j] >= shared[i * width + j + 1])
        {
            lines.push(format!("- {}", a[i]));
            i += 1;
        } else {
            lines.push(format!("+ {}", b[j]));
            j += 1;
        }
    }
    lines.join("\n")
}

fn describe(id: String, tool: &str, e: &Value, worktree: &Path) -> PermissionRequest {
    let t = |k: &str| e[k].as_str().unwrap_or_default().to_owned();
    let path = || relative_path(&worktree.to_string_lossy(), &t("file_path"));
    let (title, code, detail) = match tool {
        "Bash" | "PowerShell" => ("Solicita ejecutar un comando", t("command"), t("description")),
        "Edit" => {
            ("Solicita editar un archivo", diff_lines(&t("old_string"), &t("new_string")), path())
        }
        "Write" => ("Solicita escribir un archivo", diff_lines("", &t("content")), path()),
        "Read" => ("Solicita leer un archivo", path(), String::new()),
        "WebFetch" => ("Solicita abrir una página web", t("url"), t("prompt")),
        "WebSearch" => ("Solicita buscar en la web", t("query"), String::new()),
        "ExitPlanMode" => ("Propone un plan y pide empezar", t("plan"), String::new()),
        _ => (
            "Solicita usar una herramienta",
            serde_json::to_string_pretty(e).unwrap_or_default(),
            tool.to_owned(),
        ),
    };
    let command = matches!(tool, "Bash" | "PowerShell").then(|| code.clone());
    PermissionRequest { id, tool: tool.into(), title: title.into(), code, detail, command }
}

#[cfg(test)]
mod tests {
    #[test]
    fn marks_only_what_changed() {
        assert_eq!(super::diff_lines("a\nb\nc", "a\nX\nY\nc"), "  a\n- b\n+ X\n+ Y\n  c");
        assert_eq!(super::diff_lines("a\na", "a"), "  a\n- a");
        assert_eq!(super::diff_lines("", "a"), "+ a");
        // Two changes apart: what sits between them did not change.
        assert_eq!(
            super::diff_lines("a\nsum\nb\n}\nc\nfix\nd", "a\nSUM\nb\n}\nc\nFIX\nd"),
            "  a\n- sum\n+ SUM\n  b\n  }\n  c\n- fix\n+ FIX\n  d"
        );
        // Too big to compare: whole, never cut.
        let huge = super::diff_lines(&"x\n".repeat(1001), &"x\n".repeat(1000));
        assert_eq!((huge.lines().count(), huge.matches("- x").count()), (2001, 1001));
    }
}
