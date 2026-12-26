//! The projects of the person, and what each one runs without asking.

use super::{AllowedCommand, Db, Project};
use crate::common::{Reason, Res};
use rusqlite::Row;

/// Those that the person has in Lacrax: neither one they took out, nor the one of the chats.
const PROJECTS: &str =
    "select id, name, path, is_pinned from projects where id <> '' and is_gone = 0";

fn read_project(r: &Row) -> rusqlite::Result<Project> {
    Ok(Project {
        id: r.get("id")?,
        name: r.get("name")?,
        path: r.get("path")?,
        is_pinned: r.get("is_pinned")?,
    })
}

impl Db {
    pub fn projects(&self) -> Res<Vec<Project>> {
        self.all(&format!("{PROJECTS} order by name collate nocase"), [], read_project)
    }

    pub fn project(&self, id: &str) -> Res<Project> {
        let project = self.one(&format!("{PROJECTS} and id = ?1"), [id], read_project)?;
        project.ok_or(Reason::ProjectMissing.into())
    }

    /// Where a project is, also one that was taken out: a copy of its tasks may still be there.
    pub fn repo(&self, project: &str) -> Res<String> {
        let ask = "select path from projects where id = ?1 and id <> ''";
        self.one(ask, [project], |r| r.get("path"))?.ok_or(Reason::ProjectMissing.into())
    }

    /// One that was here before comes back as it was, with its tasks.
    pub fn add_project(&self, p: &Project) -> Res<()> {
        self.change(
            "insert into projects (id, name, path) values (?1, ?2, ?3)
             on conflict (path) do update set is_gone = 0",
            [&p.id, &p.name, &p.path],
        )
    }

    /// Nothing of it is deleted but what it could run without asking: back, it asks again.
    pub fn remove_project(&self, id: &str) -> Res<()> {
        self.together(|| {
            self.change("delete from allowed where project = ?1", [id])?;
            self.change("update projects set is_gone = 1 where id = ?1", [id])
        })
    }

    pub fn rename_project(&self, id: &str, name: &str) -> Res<()> {
        self.change("update projects set name = ?2 where id = ?1", [id, name])
    }

    pub fn allowed(&self) -> Res<Vec<AllowedCommand>> {
        self.all("select project, command from allowed order by command", [], |r| {
            Ok(AllowedCommand { project: r.get("project")?, command: r.get("command")? })
        })
    }

    pub fn allow(&self, project: &str, command: &str) -> Res<()> {
        self.change("insert or ignore into allowed values (?1, ?2)", [project, command])
    }

    pub fn revoke(&self, project: &str, command: &str) -> Res<()> {
        self.change("delete from allowed where project = ?1 and command = ?2", [project, command])
    }
}
