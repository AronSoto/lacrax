//! Lacrax next to the clock: its icon, which has the piece when somebody waits, and its menu.

use super::{Cue, closing, menu, window};
use crate::{ai::Ai, common::lock};
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tauri::{
    AppHandle, Emitter, Manager, Wry,
    image::Image,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};

const ID: &str = "lacrax";
/// What the icon measures before the scale of the screen.
const SIZE: f64 = 16.0;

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

/// How much of the plan of an AI is used, or why nobody knows.
#[derive(Serialize, Deserialize, Clone, Debug)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub(crate) struct TrayPlan {
    pub ai: Ai,
    pub name: String,
    /// From 0 to 1.
    pub used: Option<f64>,
    pub words: String,
    /// "muted", "amber" or "red".
    pub tone: String,
}

/// What it says, written by the window in the language of the person.
#[derive(Serialize, Deserialize, Clone, Debug)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub(crate) struct TrayWords {
    /// With the mouse on the icon.
    pub tip: String,
    /// "dark" or "light": that of Lacrax, which may not be the one of Windows.
    pub theme: String,
    /// The one they are written in, for a screen reader to choose its voice.
    pub language: String,
    /// How many tasks wait for the person. Empty with none, and then the icon has no piece.
    pub waiting: String,
    pub open: String,
    pub new_task: String,
    pub plans: Vec<TrayPlan>,
    /// Empty: there is no new version ready to go in.
    pub update: String,
    pub quit: String,
}

/// What each line of the menu does.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub(crate) enum TrayLine {
    Open,
    NewTask,
    Ais,
    Update,
    Quit,
}

/// The last words that came. Without them there is no window to talk to.
#[derive(Default)]
pub(crate) struct Tray(Mutex<Option<TrayWords>>);

/// For the menu, when it opens for the first time.
pub(crate) fn words(app: &AppHandle) -> Option<TrayWords> {
    lock(&app.state::<Tray>().0).clone()
}

/// The window is alive: it can ask, and hear the answer.
pub(crate) fn speaks(app: &AppHandle) -> bool {
    lock(&app.state::<Tray>().0).is_some()
}

pub(crate) fn is_there(app: &AppHandle) -> bool {
    app.tray_by_id(ID).is_some()
}

pub(crate) fn show(app: &AppHandle, words: TrayWords) -> tauri::Result<()> {
    let tray = app.state::<Tray>();
    // Held to the end: two that arrive together leave the icon of one with the menu of the other.
    let mut last = lock(&tray.0);
    let words = last.insert(words);
    let _ = app.emit_to(menu::LABEL, "tray-words", &*words);
    draw(app, words)
}

/// Windows went from dark to light, or back.
pub(crate) fn repaint(app: &AppHandle) {
    let tray = app.state::<Tray>();
    // With the same lock: the words that arrive meanwhile are drawn after these.
    if let Some(words) = &*lock(&tray.0) {
        let _ = draw(app, words);
    }
}

fn draw(app: &AppHandle, words: &TrayWords) -> tauri::Result<()> {
    let icon = icon(app, !words.waiting.is_empty());
    let menu = if menu::IS_OURS { None } else { Some(system_menu(app, words)?) };
    if let Some(shown) = app.tray_by_id(ID) {
        shown.set_icon(Some(icon))?;
        shown.set_tooltip(Some(&words.tip))?;
        return if menu.is_some() { shown.set_menu(menu) } else { Ok(()) };
    }
    // Not kept anywhere: a copy of it would leave the icon there after closing.
    let mut new = TrayIconBuilder::with_id(ID)
        .icon(icon)
        .tooltip(&words.tip)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, e| {
            if let Some(line) = LINES.into_iter().find(|line| id(*line) == e.id().as_ref()) {
                press(app, line);
            }
        })
        .on_tray_icon_event(|tray, e| touch(tray.app_handle(), &e));
    if let Some(menu) = &menu {
        new = new.menu(menu);
    }
    new.build(app).map(drop)
}

fn touch(app: &AppHandle, e: &TrayIconEvent) {
    match e {
        TrayIconEvent::Click { button, button_state: MouseButtonState::Up, rect, .. } => {
            match button {
                MouseButton::Left => press(app, TrayLine::Open),
                MouseButton::Right if menu::IS_OURS => menu::toggle(app, *rect),
                _ => {}
            }
        }
        TrayIconEvent::Enter { .. } if menu::IS_OURS => menu::prepare(app),
        _ => {}
    }
}

pub(crate) fn press(app: &AppHandle, line: TrayLine) {
    let cue = match line {
        TrayLine::Quit => return closing::leave(app),
        TrayLine::Open => Cue::Open,
        TrayLine::NewTask => Cue::NewTask,
        TrayLine::Ais => Cue::Ais,
        // The window knows which task to come back to, and tells what went wrong.
        TrayLine::Update => Cue::Update,
    };
    if line != TrayLine::Update {
        window::bring_to_front(app);
    }
    let _ = app.emit("cue", cue);
}

const LINES: [TrayLine; 5] =
    [TrayLine::Open, TrayLine::NewTask, TrayLine::Ais, TrayLine::Update, TrayLine::Quit];

fn id(line: TrayLine) -> String {
    format!("{line:?}")
}

/// The same lines, where the menu is that of the system.
fn system_menu(app: &AppHandle, words: &TrayWords) -> tauri::Result<Menu<Wry>> {
    let menu = Menu::new(app)?;
    let add = |line: TrayLine, text: &str| {
        menu.append(&MenuItem::with_id(app, id(line), literal(text), true, None::<&str>)?)
    };
    let end_group = || menu.append(&PredefinedMenuItem::separator(app)?);
    if words.waiting.is_empty() {
        add(TrayLine::Open, &words.open)?;
    } else {
        add(TrayLine::Open, &format!("{} ({})", words.open, words.waiting))?;
    }
    add(TrayLine::NewTask, &words.new_task)?;
    end_group()?;
    for plan in &words.plans {
        add(TrayLine::Ais, &format!("{}: {}", plan.name, plan.words))?;
    }
    if !words.plans.is_empty() {
        end_group()?;
    }
    if !words.update.is_empty() {
        add(TrayLine::Update, &words.update)?;
    }
    add(TrayLine::Quit, &words.quit)?;
    Ok(menu)
}

/// In a menu of the system, an "&" alone underlines the next letter.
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
