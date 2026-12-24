//! The window: born with the color of its theme, and where the person left it.

use super::tray;
use crate::engine::Engine;
use serde::{Deserialize, Serialize};
use std::{sync::Arc, thread};
use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalSize, Theme, WebviewWindow, WebviewWindowBuilder,
    WindowEvent, window::Color,
};

/// `--background` in tokens.css. Without it the window is white until the page is painted.
const DARK: Color = Color(0x10, 0x11, 0x13, 0xff);
const LIGHT: Color = Color(0xf1, 0xf1, 0xef, 0xff);

/// In pixels of the screen. Maximized, it keeps the size it goes back to.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
pub struct Place {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    maximized: bool,
}

impl Place {
    /// Enough of its title bar is on a screen to take it from there: one may have been unplugged.
    fn is_reachable(&self, screens: &[(PhysicalPosition<i32>, PhysicalSize<u32>)]) -> bool {
        const HOLD: i32 = 80;
        screens.iter().any(|(at, size)| {
            let (right, bottom) = (at.x + size.width as i32, at.y + size.height as i32);
            self.x + self.width as i32 >= at.x + HOLD
                && self.x + HOLD <= right
                && self.y >= at.y - HOLD / 4
                && self.y + HOLD / 2 <= bottom
        })
    }
}

fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window("main")
}

pub fn bring_to_front(app: &AppHandle) {
    if let Some(v) = main_window(app) {
        let _ = v.unminimize();
        let _ = v.as_ref().show();
        let _ = v.show();
        let _ = v.set_focus();
    }
}

pub fn show_if_hidden(app: &AppHandle) {
    if main_window(app).is_some_and(|v| !v.is_visible().unwrap_or(false)) {
        bring_to_front(app);
    }
}

pub fn hide(app: &AppHandle) {
    if let Some(v) = main_window(app) {
        let _ = v.hide();
        rest(&v);
    }
}

/// Only the web view tells the page that nobody looks: hiding its window leaves it drawing.
fn rest(v: &WebviewWindow) {
    let _ = v.as_ref().hide();
}

/// Before it closes, and before an update closes it.
pub fn remember_place(app: &AppHandle) {
    let (Some(engine), Some(v)) = (app.try_state::<Arc<Engine>>(), main_window(app)) else {
        return;
    };
    // Minimized it is nowhere: what is saved from before is better.
    if v.is_minimized().unwrap_or(true) {
        return;
    }
    let (Ok(at), Ok(size), Ok(maximized)) = (v.outer_position(), v.inner_size(), v.is_maximized())
    else {
        return;
    };
    let db = engine.db();
    let place = match db.data::<Place>("window") {
        Some(before) if maximized => Place { maximized, ..before },
        _ => Place { x: at.x, y: at.y, width: size.width, height: size.height, maximized },
    };
    let _ = db.set_data("window", &place);
}

fn put_back(v: &WebviewWindow, place: Place) -> tauri::Result<()> {
    let screens: Vec<_> =
        v.available_monitors()?.iter().map(|m| (*m.position(), *m.size())).collect();
    if place.is_reachable(&screens) {
        v.set_position(PhysicalPosition::new(place.x, place.y))?;
        v.set_size(PhysicalSize::new(place.width, place.height))?;
    }
    if place.maximized { v.maximize() } else { Ok(()) }
}

/// Hidden until it has the color of its theme: "dark", "light" or "system".
pub fn open(
    app: &tauri::App,
    theme: &str,
    place: Option<Place>,
    stays_hidden: bool,
    on_close: impl Fn(&AppHandle) + Send + 'static,
) -> tauri::Result<()> {
    // The page needs it before its first paint, and the settings take longer to arrive.
    let script = format!(
        "{{ const set = () => {{ const system = matchMedia('(prefers-color-scheme: light)').matches;
            const light = {theme:?} === 'light' || ({theme:?} === 'system' && system);
            document.documentElement.dataset.theme = light ? 'light' : 'dark'; }};
          if (document.documentElement) set();
          else new MutationObserver((_, o) => {{ if (document.documentElement) {{ o.disconnect(); set(); }} }})
            .observe(document, {{ childList: true }}); }}"
    );
    let window = WebviewWindowBuilder::from_config(app.handle(), &app.config().app.windows[0])?
        .initialization_script(script)
        .visible(false)
        .build()?;
    let light = theme == "light" || (theme == "system" && window.theme()? == Theme::Light);
    window.set_background_color(Some(if light { LIGHT } else { DARK }))?;
    if let Some(place) = place {
        // In the middle of the screen, as the first time, is better than no window.
        let _ = put_back(&window, place);
    }
    let handle = app.handle().clone();
    window.on_window_event(move |e| match e {
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            on_close(&handle);
        }
        WindowEvent::ThemeChanged(_) => {
            // Not in this thread: the icon is changed from here, and would wait for itself.
            let app = handle.clone();
            thread::spawn(move || tray::repaint(&app));
        }
        _ => {}
    });
    if stays_hidden {
        rest(&window);
        return Ok(());
    }
    window.show()?;
    window.set_focus()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_window_is_born_with_the_color_of_the_page() {
        let tokens = include_str!("../../../src/styles/tokens.css");
        let declared: Vec<&str> =
            tokens.lines().filter_map(|l| l.trim().strip_prefix("--background: ")).collect();
        let hex = |c: Color| format!("#{:02x}{:02x}{:02x};", c.0, c.1, c.2);
        assert_eq!(declared, [hex(DARK), hex(LIGHT)]);
    }

    #[test]
    fn a_window_is_never_put_back_where_nobody_can_take_it() {
        let screen = |x, y| (PhysicalPosition::new(x, y), PhysicalSize::new(1920, 1080));
        let at = |x, y| Place { x, y, width: 1360, height: 860, maximized: false };
        let one = [screen(0, 0)];
        // A maximized or snapped window sits a few pixels outside.
        for place in [at(0, 0), at(-8, -8), at(-1200, 300), at(1800, 1000)] {
            assert!(place.is_reachable(&one), "{place:?}");
        }
        // On a second screen that is no longer there, and with the title bar above the top.
        for place in [at(2400, 100), at(-1340, 100), at(100, -400), at(100, 1070)] {
            assert!(!place.is_reachable(&one), "{place:?}");
        }
        assert!(at(2400, 100).is_reachable(&[screen(0, 0), screen(1920, 0)]));
        assert!(!at(100, 100).is_reachable(&[]));
    }
}
