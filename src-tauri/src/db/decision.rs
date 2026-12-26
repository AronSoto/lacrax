//! What the person is asked for in a task, depending on its status.

use crate::{
    ai::{Limit, Question, permissions::PermissionRequest},
    common::Problem,
};
use serde::{Deserialize, Serialize};

/// Neither the window nor the history has the name of each one: its fields already say which it is.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(untagged)]
pub enum Decision {
    Permission(PermissionRequest),
    Question(Question),
    Limit(SpentLimit),
    Review(Review),
    Problem(Problem),
}

/// The window of the plan that ran out, and when it is back.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct SpentLimit {
    pub limit: Limit,
}

/// What a finished task shows until the person closes it.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct Review {
    pub summary: String,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        ai::permissions::RequestKind,
        common::Reason,
        db::{Db, Status, Task},
    };
    use std::path::Path;

    fn with_a_task() -> Db {
        let db = Db::open(Path::new(":memory:")).unwrap();
        db.create_task(&Task { id: "t".into(), ..Default::default() }).unwrap();
        db
    }

    fn request(kind: RequestKind, code: &str, detail: &str) -> Decision {
        let (id, code, detail) = ("r1".into(), code.into(), detail.into());
        Decision::Permission(PermissionRequest::new(id, kind, code, detail))
    }

    #[test]
    fn a_decision_is_kept_as_always_and_nobody_is_asked_twice_after_an_update() {
        let options = vec!["Blue".to_owned(), "Green".into()];
        let limit = Limit::new("session", 100.0, 1_766_000_000_000);
        // Written out by the version before this type: whoever waits is compared with it.
        let all = [
            (
                Some(request(RequestKind::Command, "npm test", "Runs the tests")),
                r#"{"code":"npm test","command":"npm test","detail":"Runs the tests","everywhere":false,"id":"r1","kind":"command","outside":"","subject":"npm test"}"#,
            ),
            (
                Some(request(RequestKind::Edit, "- a\n+ b", "src/a.rs")),
                r#"{"code":"- a\n+ b","command":null,"detail":"src/a.rs","everywhere":false,"id":"r1","kind":"edit","outside":"","subject":"src/a.rs"}"#,
            ),
            (
                Some(Decision::Question(Question { question: "Which?".into(), options })),
                r#"{"options":["Blue","Green"],"question":"Which?"}"#,
            ),
            (
                Some(Decision::Limit(SpentLimit { limit })),
                r#"{"limit":{"days":0,"kind":"session","resets_at":1766000000000,"scope":"","used":100.0}}"#,
            ),
            (
                Some(Decision::Review(Review { summary: "It is done.".into() })),
                r#"{"summary":"It is done."}"#,
            ),
            (
                Some(Decision::Problem(Reason::ClaudeError.with("Overloaded"))),
                r#"{"detail":"Overloaded","reason":"claude_error"}"#,
            ),
            (None, "null"),
        ];
        let db = with_a_task();
        for (decision, text) in all {
            db.change("update tasks set status = 'stopped', decision = ?1", [text]).unwrap();
            assert_eq!(db.task("t").unwrap().decision, decision, "{text}");
            let is_new = db.set_status("t", Status::Stopped, decision.as_ref()).unwrap();
            assert!(!is_new, "it would be told again: {text}");
            db.set_status("t", Status::Running, decision.as_ref()).unwrap();
            let kept = db.one("select decision from tasks", [], |r| r.get::<_, String>(0)).unwrap();
            assert_eq!(kept.as_deref(), Some(text));
        }
    }

    #[test]
    fn what_an_older_version_left_is_read_and_what_nobody_understands_is_nothing() {
        let db = with_a_task();
        let read = |text: &str| {
            db.change("update tasks set decision = ?1", [text]).unwrap();
            db.task("t").unwrap().decision
        };
        let question = Question { question: "Which?".into(), options: Vec::new() };
        assert_eq!(read(r#"{"question":"Which?"}"#), Some(Decision::Question(question)));
        // From before a window of the plan said how many days it lasts.
        let limit = Limit::new("session", 100.0, 1);
        let before = r#"{"limit":{"kind":"session","resets_at":1,"scope":"","used":100.0}}"#;
        assert_eq!(read(before), Some(Decision::Limit(SpentLimit { limit })));
        for text in ["", "half a {", "[]", "{}", r#"{"reason":"of_another_version","detail":""}"#] {
            assert_eq!(read(text), None, "{text:?}");
        }
    }
}
