//! What Windows shows outside the window, which writes its words. A click opens the task.

use crate::common::no_window;
use std::{fs, path::Path, process::Command};
use windows::{
    Data::Xml::Dom::XmlDocument,
    Foundation::TypedEventHandler,
    UI::Notifications::{ToastNotification, ToastNotificationManager},
    core::{HSTRING, Result},
};

const GROUP: &str = "tasks";
/// The tag of a notice that is of no task.
const OWN: &str = "lacrax";

/// Windows names each notice by its program: the installer tells it, and without one, this does.
pub fn introduce(id: &str, program: &Path, home: &Path) {
    let icon = home.join("icon.png");
    if program.with_file_name("uninstall.exe").exists()
        || fs::write(&icon, include_bytes!("../../icons/128x128.png")).is_err()
    {
        return;
    }
    let key = format!(r"HKCU\Software\Classes\AppUserModelId\{id}");
    for (name, value) in [("DisplayName", "Lacrax".into()), ("IconUri", icon.to_string_lossy())] {
        let mut c = Command::new("reg");
        let _ = no_window(&mut c).args(["add", &key, "/v", name, "/d", &value, "/f"]).output();
    }
}

/// An agent can write anything: here it is only text, and what XML does not allow is left out.
fn escape(text: &str) -> String {
    text.chars()
        .filter(|c| !c.is_control() && !matches!(c, '\u{fffe}' | '\u{ffff}'))
        .map(|c| match c {
            '&' => "&amp;".into(),
            '<' => "&lt;".into(),
            '>' => "&gt;".into(),
            c => c.to_string(),
        })
        .collect()
}

fn layout(title: &str, body: &str, project: &str) -> String {
    let [title, body, project] = [title, body, project].map(escape);
    let from = match project.as_str() {
        "" => String::new(),
        _ => format!(r#"<text placement="attribution">{project}</text>"#),
    };
    format!(
        r#"<toast><visual><binding template="ToastGeneric"><text>{title}</text><text>{body}</text>{from}</binding></visual></toast>"#
    )
}

/// A task has one notice at most: the new one takes the place of the one before.
pub fn show(
    id: &str,
    [task, project, title, body]: [&str; 4],
    on_click: impl Fn() + Send + Sync + 'static,
) -> Result<()> {
    let xml = XmlDocument::new()?;
    xml.LoadXml(&HSTRING::from(layout(title, body, project)))?;
    let toast = ToastNotification::CreateToastNotification(&xml)?;
    toast.SetTag(&HSTRING::from(if task.is_empty() { OWN } else { task }))?;
    toast.SetGroup(&HSTRING::from(GROUP))?;
    toast.Activated(&TypedEventHandler::new(move |_, _| {
        on_click();
        Ok(())
    }))?;
    ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(id))?.Show(&toast)
}

/// Once the person has answered, it would ask for something that is no longer waiting.
pub fn remove(id: &str, task: &str) {
    let [task, group, id] = [task, GROUP, id].map(HSTRING::from);
    let _ = ToastNotificationManager::History()
        .and_then(|h| h.RemoveGroupedTagWithId(&task, &group, &id));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_an_agent_writes_is_only_text() {
        let hostile = "</text></binding></visual><actions/> & \u{1b}[31m \"a\" \0 ñ 🎉";
        let xml = XmlDocument::new().unwrap();
        xml.LoadXml(&HSTRING::from(layout(hostile, hostile, "shop"))).unwrap();
        let texts = xml.GetElementsByTagName(&HSTRING::from("text")).unwrap();
        assert_eq!(texts.Length().unwrap(), 3);
        assert_eq!(xml.GetElementsByTagName(&HSTRING::from("actions")).unwrap().Length(), Ok(0));
        let said = texts.GetAt(0).unwrap().InnerText().unwrap().to_string_lossy();
        assert_eq!(said, "</text></binding></visual><actions/> & [31m \"a\"  ñ 🎉");
    }
}
