//! What a Linux desktop shows outside the window, which writes its words. A click opens the task.

use super::escape;
use crate::common::lock;
use std::{
    collections::HashMap,
    path::Path,
    sync::{Arc, LazyLock, Mutex},
    thread,
    time::Duration,
};
use zbus::{Result, blocking::connection::Builder, proxy, zvariant::Value};

/// Whoever waits for it may have the engine stopped: a desktop that hangs cannot hang Lacrax.
const PATIENCE: Duration = Duration::from_secs(2);

/// https://specifications.freedesktop.org/notification-spec
#[proxy(
    interface = "org.freedesktop.Notifications",
    default_service = "org.freedesktop.Notifications",
    default_path = "/org/freedesktop/Notifications",
    gen_async = false
)]
trait Notifications {
    #[allow(clippy::too_many_arguments)]
    fn notify(
        &self,
        app: &str,
        replaces: u32,
        icon: &str,
        title: &str,
        body: &str,
        actions: &[&str],
        hints: HashMap<&str, Value<'_>>,
        lasts: i32,
    ) -> Result<u32>;
    fn close_notification(&self, id: u32) -> Result<()>;
    #[zbus(signal)]
    fn action_invoked(&self, id: u32, action: &str) -> Result<()>;
}

type OnClick = Arc<dyn Fn() + Send + Sync>;

#[derive(Default)]
struct Desktop {
    /// Kept open: a desktop takes away the notices of whoever hangs up.
    server: Option<NotificationsProxy<'static>>,
    /// The notice of each task, by the number the desktop gave it.
    shown: HashMap<String, (u32, OnClick)>,
}

static DESKTOP: LazyLock<Mutex<Desktop>> = LazyLock::new(Mutex::default);

/// The package brings the name and the icon.
pub(crate) fn introduce(_id: &str, _program: &Path, _home: &Path) {}

fn connect() -> Result<NotificationsProxy<'static>> {
    let bus = Builder::session()?.method_timeout(PATIENCE).build()?;
    let server = NotificationsProxy::new(&bus)?;
    let clicks = server.receive_action_invoked()?;
    thread::spawn(move || {
        for click in clicks {
            let Ok(click) = click.args() else { continue };
            let on_click = {
                let desktop = lock(&DESKTOP);
                let mut all = desktop.shown.values();
                all.find(|(id, _)| *id == click.id).map(|(_, on_click)| on_click.clone())
            };
            if let Some(on_click) = on_click {
                on_click();
            }
        }
    });
    Ok(server)
}

/// The title is plain text for every desktop, and the rest may be read as HTML.
fn body(text: &str, project: &str) -> String {
    let lines = [text, project].map(escape);
    lines.iter().filter(|l| !l.is_empty()).cloned().collect::<Vec<_>>().join("\n")
}

/// A task has one notice at most: the new one takes the place of the one before.
pub(crate) fn show(
    _id: &str,
    [task, project, title, text]: [&str; 4],
    on_click: impl Fn() + Send + Sync + 'static,
) -> Result<()> {
    let mut desktop = lock(&DESKTOP);
    let server = match desktop.server.take() {
        Some(server) => server,
        None => connect()?,
    };
    let before = desktop.shown.get(task).map_or(0, |(id, _)| *id);
    let hints = HashMap::from([("desktop-entry", Value::from("Lacrax"))]);
    let actions = ["default", "Lacrax"];
    let body = body(text, project);
    // If this fails, the next one knocks again.
    let id = server.notify("Lacrax", before, "lacrax", title, &body, &actions, hints, -1)?;
    desktop.server = Some(server);
    desktop.shown.insert(task.into(), (id, Arc::new(on_click)));
    Ok(())
}

/// Once the person has answered, it would ask for something that is no longer waiting.
pub(crate) fn remove(_id: &str, task: &str) {
    let mut desktop = lock(&DESKTOP);
    let Some((id, _)) = desktop.shown.remove(task) else { return };
    if let Some(server) = &desktop.server {
        let _ = server.close_notification(id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_an_agent_writes_is_only_text() {
        let said = body("<a href='x'>rm</a> & \u{1b}[31m ñ 🎉", "shop");
        assert_eq!(said, "&lt;a href='x'&gt;rm&lt;/a&gt; &amp; [31m ñ 🎉\nshop");
        assert_eq!(body("", ""), "");
    }
}
