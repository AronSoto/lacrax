//! The projects of the person, and what each one runs without asking.

use super::{AllowedCommand, Db, Project, db_error};
use crate::common::{Reason, Res};
use rusqlite::{OptionalExtension, Row};

impl Db {
    /// Those that the person has in Lacrax: neither one they took out, nor the one of the chats.
    pub fn projects(&self) -> Res<Vec<Project>> {
        let ask = "select id, name, path, is_pinned from projects where id <> '' and is_gone = 0 order by name collate nocase";
        let mut q = self.0.prepare(ask).map_err(db_error)?;
        let read = |r: &Row| {
            Ok(Project { id: r.get(0)?, name: r.get(1)?, path: r.get(2)?, is_pinned: r.get(3)? })
        };
        q.query_map([], read).map_err(db_error)?.collect::<Result<_, _>>().map_err(db_error)
    }

    pub fn project(&self, id: &str) -> Res<Project> {
        let project = self.projects()?.into_iter().find(|p| p.id == id);
        project.ok_or(Reason::ProjectMissing.into())
    }

    /// Where a project is, also one that was taken out: a copy of its tasks may still be there.
    pub fn repo(&self, project: &str) -> Res<String> {
        self.0
            .query_row("select path from projects where id = ?1 and id <> ''", [project], |r| {
                r.get(0)
            })
            .optional()
            .map_err(db_error)?
            .ok_or(Reason::ProjectMissing.into())
    }

    /// One that was here before comes back as it was, with its tasks.
    pub fn add_project(&self, p: &Project) -> Res<()> {
        self.0
            .execute(
                "insert into projects (id, name, path) values (?1, ?2, ?3)
                 on conflict (path) do update set is_gone = 0",
                [&p.id, &p.name, &p.path],
            )
            .map_err(db_error)
            .map(drop)
    }

    /// Nothing of it is deleted but what it could run without asking: back, it asks again.
    pub fn remove_project(&self, id: &str) -> Res<()> {
        let t = self.0.unchecked_transaction().map_err(db_error)?;
        t.execute("delete from allowed where project = ?1", [id]).map_err(db_error)?;
        t.execute("update projects set is_gone = 1 where id = ?1", [id]).map_err(db_error)?;
        t.commit().map_err(db_error)
    }

    pub fn rename_project(&self, id: &str, name: &str) -> Res<()> {
        self.0
            .execute("update projects set name = ?2 where id = ?1", [id, name])
            .map_err(db_error)
            .map(drop)
    }

    pub fn allowed(&self) -> Res<Vec<AllowedCommand>> {
        let mut q = self
            .0
            .prepare("select project, command from allowed order by command")
            .map_err(db_error)?;
        q.query_map([], |r| Ok(AllowedCommand { project: r.get(0)?, command: r.get(1)? }))
            .map_err(db_error)?
            .collect::<Result<_, _>>()
            .map_err(db_error)
    }

    pub fn allow(&self, project: &str, command: &str) -> Res<()> {
        self.0
            .execute("insert or ignore into allowed values (?1, ?2)", [project, command])
            .map_err(db_error)
            .map(drop)
    }

    pub fn revoke(&self, project: &str, command: &str) -> Res<()> {
        self.0
            .execute("delete from allowed where project = ?1 and command = ?2", [project, command])
            .map_err(db_error)
            .map(drop)
    }
}
