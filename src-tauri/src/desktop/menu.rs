//! The menu next to the clock: a window of its own, `menu.html`, with the words of `tray.rs`.

#[cfg(windows)]
use super::hidden_icons::{self, Move};
use super::window::{self, Screen, rest};
use crate::common::lock;
use std::{sync::Mutex, thread};
use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalRect, PhysicalSize, Rect, WebviewUrl,
    WebviewWindow, WebviewWindowBuilder, WindowEvent,
};

/// On Linux and on a Mac the menu is that of the system.
pub(crate) const IS_OURS: bool = cfg!(windows);
pub(crate) const LABEL: &str = "menu";

/// How wide it is, and the room around it for its shadow: both are in TrayMenu.module.css.
const WIDTH: f64 = 336.0;
const ROOM: f64 = 64.0;
/// Between the menu and its icon, the taskbar or the edge of the screen.
const GAP: f64 = 12.0;

type Icon = PhysicalRect<i32, u32>;

#[derive(Default)]
struct State {
    is_born: bool,
    /// As its page last measured it. Nothing until it is painted.
    height: Option<f64>,
    /// The icon it was opened from, while it is open or about to be.
    opened_from: Option<Icon>,
    is_shown: bool,
    /// Open without the focus, which is not its own to lose.
    is_guest: bool,
}

#[derive(Default)]
pub(crate) struct Menu(Mutex<State>);

fn with<T>(app: &AppHandle, what: impl FnOnce(&mut State) -> T) -> T {
    what(&mut lock(&app.state::<Menu>().0))
}

/// The mouse got to the icon: by the time it presses, the menu is ready.
pub(crate) fn prepare(app: &AppHandle) {
    if with(app, |menu| std::mem::replace(&mut menu.is_born, true)) {
        return;
    }
    let app = app.clone();
    // Not in this thread: Windows would wait for itself.
    thread::spawn(move || {
        if build(&app).is_err() {
            let was_asked = with(&app, |menu| std::mem::take(menu).opened_from.is_some());
            // Without its menu, the window is the way to everything that it has.
            if was_asked {
                window::bring_to_front(&app);
            }
        }
    });
}

fn build(app: &AppHandle) -> tauri::Result<()> {
    let window = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("menu.html".into()))
        .title("Lacrax")
        .decorations(false)
        .shadow(false)
        .resizable(false)
        .skip_taskbar(true)
        .always_on_top(true)
        .focused(false)
        .visible(false);
    // On a Mac it is not ours, and there this asks for something private of the system.
    #[cfg(not(target_os = "macos"))]
    let window = window.transparent(true);
    let window = window.build()?;
    rest(&window);
    let handle = app.clone();
    window.on_window_event(move |e| match e {
        // It also loses it when it is born, and by then it may have been asked for.
        WindowEvent::Focused(false) if with(&handle, |menu| menu.is_shown && !menu.is_guest) => {
            close(&handle);
        }
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            close(&handle);
        }
        _ => {}
    });
    Ok(())
}

/// The person presses the icon: it opens, or closes if it was open.
pub(crate) fn toggle(app: &AppHandle, icon: Rect) {
    if with(app, |menu| menu.opened_from.is_some()) {
        return close(app);
    }
    let (at, size) = (icon.position.to_physical(1.0), icon.size.to_physical(1.0));
    with(app, |menu| menu.opened_from = Some(Icon { position: at, size }));
    prepare(app);
    show(app);
}

/// Its page is painted, and this is what it measures.
pub(crate) fn fit(app: &AppHandle, height: f64) {
    with(app, |menu| menu.height = Some(height));
    show(app);
}

pub(crate) fn close(app: &AppHandle) {
    let was_shown = with(app, |menu| {
        menu.opened_from = None;
        std::mem::take(&mut menu.is_shown)
    });
    if let Some(v) = app.get_webview_window(LABEL).filter(|_| was_shown) {
        let _ = v.hide();
        rest(&v);
    }
}

/// Once it is asked for and its page is ready, whichever comes last.
fn show(app: &AppHandle) {
    let (icon, height) = with(app, |menu| (menu.opened_from, menu.height));
    let (Some(icon), Some(height), Some(v)) = (icon, height, app.get_webview_window(LABEL)) else {
        return;
    };
    let _ = put_next_to(&v, icon, height);
    if !with(app, |menu| std::mem::replace(&mut menu.is_shown, true)) {
        // Among the icons that Windows hides, taking the focus would close them.
        #[cfg(windows)]
        let is_guest = hidden_icons::hold(middle(&icon));
        #[cfg(not(windows))]
        let is_guest = false;
        with(app, |menu| menu.is_guest = is_guest);
        let _ = v.set_focusable(!is_guest);
        let _ = v.as_ref().show();
        let _ = v.show();
        if is_guest {
            #[cfg(windows)]
            watch(app, v);
        } else {
            let _ = v.set_focus();
        }
    }
}

/// Without the focus nobody tells it that the person is somewhere else.
#[cfg(windows)]
fn watch(app: &AppHandle, v: WebviewWindow) {
    let Ok(own) = v.hwnd().map(|own| own.0 as isize) else { return };
    let app = app.clone();
    thread::spawn(move || {
        let look = hidden_icons::Watch::new(own);
        while with(&app, |menu| menu.is_shown) {
            match look.look() {
                Move::Nothing => thread::sleep(std::time::Duration::from_millis(30)),
                Move::Leaves => return close(&app),
                Move::Keys => {
                    with(&app, |menu| menu.is_guest = false);
                    let _ = v.set_focusable(true);
                    let _ = v.set_focus();
                    return;
                }
            }
        }
    });
}

fn put_next_to(v: &WebviewWindow, icon: Icon, height: f64) -> tauri::Result<()> {
    let (x, y) = middle(&icon);
    let there = v.monitor_from_point(x.into(), y.into())?;
    let Some(screen) = there.map_or_else(|| v.primary_monitor(), |m| Ok(Some(m)))? else {
        return Ok(());
    };
    let place = beside(&icon, height, screen.work_area(), screen.scale_factor());
    v.set_position(place.position)?;
    v.set_size(place.size)
}

fn middle(Icon { position: at, size }: &Icon) -> (i32, i32) {
    (at.x + size.width as i32 / 2, at.y + size.height as i32 / 2)
}

/// Over its icon and whole. A press on the room for its shadow closes it, also over the taskbar.
fn beside(icon: &Icon, height: f64, screen: &Screen, scale: f64) -> Screen {
    let px = |n: f64| (n * scale).round() as i32;
    let (width, height, gap, room) = (px(WIDTH), px(height), px(GAP), px(ROOM));
    let within = |wanted: i32, start: i32, length: u32, own: i32| {
        wanted.min(start + length as i32 - gap - own).max(start + gap)
    };
    let (at, size) = (screen.position, screen.size);
    let x = within(middle(icon).0 - width / 2, at.x, size.width, width);
    let y = within(icon.position.y - gap - height, at.y, size.height, height);
    PhysicalRect {
        position: PhysicalPosition::new(x - room, y - room),
        size: PhysicalSize::new((width + 2 * room) as u32, (height + 2 * room) as u32),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(x: i32, y: i32, width: u32, height: u32) -> Screen {
        PhysicalRect {
            position: PhysicalPosition::new(x, y),
            size: PhysicalSize::new(width, height),
        }
    }

    /// Where the menu is seen, without the room for its shadow: left, top, right and bottom.
    fn seen(icon: Icon, screen: Screen, scale: f64) -> [i32; 4] {
        let Screen { position: at, size } = beside(&icon, 230.0, &screen, scale);
        let room = (ROOM * scale) as i32;
        let (right, bottom) = (at.x + size.width as i32, at.y + size.height as i32);
        [at.x + room, at.y + room, right - room, bottom - room]
    }

    #[test]
    fn it_opens_over_its_icon_and_whole_wherever_the_taskbar_is() {
        // Below, as in Windows 11, with the icon far from the corner and next to it.
        let below = rect(0, 0, 1920, 1032);
        assert_eq!(seen(rect(1500, 1044, 24, 24), below, 1.0), [1344, 790, 1680, 1020]);
        assert_eq!(seen(rect(1880, 1044, 24, 24), below, 1.0), [1572, 790, 1908, 1020]);
        // Above, on the left and on the right.
        let above = rect(0, 48, 1920, 1032);
        assert_eq!(seen(rect(1880, 12, 24, 24), above, 1.0), [1572, 60, 1908, 290]);
        let left = rect(62, 0, 1858, 1080);
        assert_eq!(seen(rect(19, 1000, 24, 24), left, 1.0), [74, 758, 410, 988]);
        let right = rect(0, 0, 1858, 1080);
        assert_eq!(seen(rect(1877, 1000, 24, 24), right, 1.0), [1510, 758, 1846, 988]);
        // Among those that Windows hides, over the taskbar: it does not cover its icon.
        assert_eq!(seen(rect(1600, 900, 24, 24), below, 1.0), [1444, 658, 1780, 888]);
    }

    #[test]
    fn it_measures_the_same_to_the_eye_on_any_screen() {
        let big = rect(0, 0, 3840, 2064);
        assert_eq!(seen(rect(3780, 2088, 48, 48), big, 2.0), [3144, 1580, 3816, 2040]);
        // One on the left of the first, whose numbers are below zero.
        let other = rect(-1920, 0, 1920, 1032);
        assert_eq!(seen(rect(-40, 1044, 24, 24), other, 1.0), [-348, 790, -12, 1020]);
        // Where it does not fit, its first line is the one that is seen.
        assert_eq!(seen(rect(100, 180, 24, 24), rect(0, 0, 300, 180), 1.0)[..2], [12, 12]);
    }

    #[test]
    fn its_page_measures_what_this_says() {
        let css = include_str!("../../../src/features/tray/TrayMenu.module.css");
        assert!(css.contains(&format!("width: {WIDTH}px;")));
        assert!(css.contains(&format!("margin: {ROOM}px;")));
    }
}
