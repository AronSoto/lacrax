//! Lacrax next to the clock: its icon, which has the piece when somebody waits, and its menu.

use super::{Cue, closing, window};
use crate::common::lock;
use serde::Deserialize;
use std::sync::Mutex;
use tauri::{
    AppHandle, Emitter, Manager, Wry,
    image::Image,
    menu::{IconMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

const ID: &str = "lacrax";
/// What the icon measures before the scale of the screen.
const SIZE: f64 = 16.0;
/// Before the id of a task, in the menu.
const TASK: &str = "task:";

/// The rectangles of assets/logo.svg: left, top, right and bottom, of the 98 it measures.
type Shape = [u32; 4];
const WHOLE: f64 = 98.0;
const FRAME: [Shape; 4] = [[0, 0, 59, 22], [0, 0, 22, 98], [0, 76, 98, 98], [76, 39, 98, 98]];
const PIECE: Shape = [68, 0, 98, 30];

type Ink = [u8; 4];
const LIGHT: Ink = [0xf5, 0xf5, 0xf3, 0xff];
const DARK: Ink = [0x1a, 0x1c, 0x22, 0xff];
const ORANGE: Ink = [0xff, 0x8f, 0x1f, 0xff];
const DEEP_ORANGE: Ink = [0xe8, 0x75, 0x00, 0xff];

#[derive(Deserialize, Clone, Debug)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct TrayTask {
    pub id: String,
    pub text: String,
}

/// What it says, written by the window in the language of the person.
#[derive(Deserialize, Clone, Debug)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub struct TrayWords {
    /// With the mouse on the icon.
    pub tip: String,
    /// The first tasks that wait for the person. With one, the icon has its piece.
    pub waiting: Vec<TrayTask>,
    pub open: String,
    pub new_task: String,
    /// Empty: there is no new version ready to go in.
    pub update: String,
    pub quit: String,
}

/// The last words that came. Without them there is no window to talk to.
#[derive(Default)]
pub struct Tray(Mutex<Option<TrayWords>>);

/// The window is alive: it can ask, and hear the answer.
pub fn speaks(app: &AppHandle) -> bool {
    lock(&app.state::<Tray>().0).is_some()
}

pub fn is_there(app: &AppHandle) -> bool {
    app.tray_by_id(ID).is_some()
}

pub fn show(app: &AppHandle, words: TrayWords) -> tauri::Result<()> {
    let tray = app.state::<Tray>();
    // Held to the end: two that arrive together leave the icon of one with the menu of the other.
    let mut last = lock(&tray.0);
    draw(app, last.insert(words))
}

/// Windows went from dark to light, or back.
pub fn repaint(app: &AppHandle) {
    let tray = app.state::<Tray>();
    // With the same lock: the words that arrive meanwhile are drawn after these.
    if let Some(words) = &*lock(&tray.0) {
        let _ = draw(app, words);
    }
}

fn draw(app: &AppHandle, words: &TrayWords) -> tauri::Result<()> {
    let (menu, icon) = (menu(app, words)?, icon(app, !words.waiting.is_empty()));
    if let Some(shown) = app.tray_by_id(ID) {
        shown.set_icon(Some(icon))?;
        shown.set_tooltip(Some(&words.tip))?;
        return shown.set_menu(Some(menu));
    }
    // Not kept anywhere: a copy of it would leave the icon there after closing.
    TrayIconBuilder::with_id(ID)
        .icon(icon)
        .tooltip(&words.tip)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, e| press(app, e.id().as_ref()))
        .on_tray_icon_event(|tray, e| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = e
            {
                press(tray.app_handle(), "open");
            }
        })
        .build(app)
        .map(drop)
}

fn press(app: &AppHandle, what: &str) {
    if what == "quit" {
        return closing::leave(app);
    }
    if what == "update" {
        // The window knows which task to come back to, and tells what went wrong.
        let _ = app.emit("cue", Cue::Update);
        return;
    }
    window::bring_to_front(app);
    let _ = match what.strip_prefix(TASK) {
        Some(task) => app.emit("open-task", task),
        None if what == "new" => app.emit("cue", Cue::NewTask),
        None => app.emit("cue", Cue::Open),
    };
}

fn menu(app: &AppHandle, words: &TrayWords) -> tauri::Result<Menu<Wry>> {
    let menu = Menu::new(app)?;
    let line = || PredefinedMenuItem::separator(app);
    let item = |id: &str, text: &str| MenuItem::with_id(app, id, literal(text), true, None::<&str>);
    // Windows draws the pictures of a menu at this size, whatever the screen.
    let square = || paint(16, &[([4, 4, 12, 12], ORANGE)], 16.0);
    for task in &words.waiting {
        let id = format!("{TASK}{}", task.id);
        let text = literal(&task.text);
        let square = Some(square());
        menu.append(&IconMenuItem::with_id(app, id, text, true, square, None::<&str>)?)?;
    }
    if !words.waiting.is_empty() {
        menu.append(&line()?)?;
    }
    menu.append(&item("open", &words.open)?)?;
    menu.append(&item("new", &words.new_task)?)?;
    menu.append(&line()?)?;
    if !words.update.is_empty() {
        menu.append(&item("update", &words.update)?)?;
    }
    menu.append(&item("quit", &words.quit)?)?;
    Ok(menu)
}

/// In a menu of Windows, an "&" alone underlines the next letter.
fn literal(text: &str) -> String {
    text.replace('&', "&&")
}

fn icon(app: &AppHandle, is_waiting: bool) -> Image<'static> {
    let screen = app.primary_monitor().ok().flatten();
    let scale = screen.map_or(1.0, |m| m.scale_factor());
    logo((SIZE * scale).round() as u32, taskbar_is_light(app), is_waiting)
}

/// The frame alone, and with its piece when it is the turn of the person.
fn logo(px: u32, on_light: bool, is_waiting: bool) -> Image<'static> {
    let (frame, piece) = if on_light { (DARK, DEEP_ORANGE) } else { (LIGHT, ORANGE) };
    let mut shapes = FRAME.map(|shape| (shape, frame)).to_vec();
    if is_waiting {
        shapes.push((PIECE, piece));
    }
    paint(px, &shapes, WHOLE)
}

/// Each side falls on a whole pixel: at this size, a soft edge is a blur.
fn paint(px: u32, shapes: &[(Shape, Ink)], whole: f64) -> Image<'static> {
    let at = |side: u32| (f64::from(side) * f64::from(px) / whole).round() as u32;
    let mut rgba = vec![0; (px * px * 4) as usize];
    for (shape, ink) in shapes {
        let [left, top, right, bottom] = shape.map(at);
        for y in top..bottom {
            for x in left..right {
                let start = ((y * px + x) * 4) as usize;
                rgba[start..start + 4].copy_from_slice(ink);
            }
        }
    }
    Image::new_owned(rgba, px, px)
}

/// Its color is a setting of its own, apart from that of the windows.
#[cfg(windows)]
fn taskbar_is_light(_: &AppHandle) -> bool {
    use windows::{
        Win32::System::Registry::{HKEY_CURRENT_USER, RRF_RT_REG_DWORD, RegGetValueW},
        core::w,
    };
    let key = w!(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");
    let (mut value, mut size) = (0_u32, 4_u32);
    // SAFETY: only a number of 32 bits is asked for, and both pointers outlive the call.
    let read = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            key,
            w!("SystemUsesLightTheme"),
            RRF_RT_REG_DWORD,
            None,
            Some((&raw mut value).cast()),
            Some(&raw mut size),
        )
    };
    read.is_ok() && value == 1
}

/// The bar of a Mac goes with its windows. On Linux, the one of GNOME is always dark.
#[cfg(not(windows))]
fn taskbar_is_light(app: &AppHandle) -> bool {
    let theme = app.get_webview_window("main").and_then(|v| v.theme().ok());
    cfg!(target_os = "macos") && theme == Some(tauri::Theme::Light)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ink(image: &Image, x: u32, y: u32) -> Ink {
        let start = ((y * image.width() + x) * 4) as usize;
        image.rgba()[start..start + 4].try_into().unwrap()
    }

    #[test]
    fn the_piece_is_there_only_when_somebody_waits() {
        const NOTHING: Ink = [0; 4];
        // At 100, 125, 150 and 200 % of scale.
        for px in [16, 20, 24, 32] {
            for (on_light, frame, piece) in [(false, LIGHT, ORANGE), (true, DARK, DEEP_ORANGE)] {
                let (alone, whole) = (logo(px, on_light, false), logo(px, on_light, true));
                assert_eq!(ink(&alone, 0, 0), frame);
                assert_eq!(ink(&alone, px - 1, px - 1), frame);
                assert_eq!(ink(&alone, px - 1, 0), NOTHING, "{px}");
                assert_eq!(ink(&whole, px - 1, 0), piece);
                // It never touches the frame, nor covers it.
                let row: Vec<_> = (0..px).map(|x| ink(&whole, x, 0)).collect();
                assert!(row.contains(&NOTHING), "the piece is stuck to the frame at {px}");
                let same = (0..px).all(|x| ink(&alone, x, px - 1) == ink(&whole, x, px - 1));
                assert!(same, "{px}");
            }
        }
    }

    #[test]
    fn it_is_the_logo_of_today() {
        // There it is lines 22 wide, and here the rectangles they fill, from its corner at 11.
        let logo = include_str!("../../../assets/logo.svg");
        for shape in ["M70 22H22V98H98V50", "M79 11H109V41H79Z", "#f5f5f3", "#ff8f1f"] {
            assert!(logo.contains(shape), "assets/logo.svg changed: {shape}");
        }
    }

    #[test]
    fn a_title_is_read_as_it_was_written() {
        assert_eq!(literal("Prices & taxes"), "Prices && taxes");
    }
}
