//! The window: born with the color of its theme, and where the person left it.

use super::tray;
use crate::{db::Key, engine::Engine};
use serde::{Deserialize, Serialize};
use std::{sync::Arc, thread};
use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalRect, PhysicalSize, Theme, WebviewWindow,
    WebviewWindowBuilder, WindowEvent, window::Color,
};

/// `--background` in tokens.css. Without it the window is white until the page is painted.
const DARK: Color = Color(0x10, 0x11, 0x13, 0xff);
const LIGHT: Color = Color(0xf1, 0xf1, 0xef, 0xff);

/// In pixels of the screen. Maximized, it keeps the size it goes back to.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
pub(crate) struct Place {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    maximized: bool,
}

/// What is left of a screen without its taskbar.
pub(crate) type Screen = PhysicalRect<i32, u32>;

impl Place {
    /// Where it goes back to. Nothing if nobody could take it from there: its screen may be gone.
    fn on(self, screens: &[Screen]) -> Option<Self> {
        let Screen { position: at, size } = screens.iter().find(|s| self.is_reachable(s))?;
        let is_smaller = self.width <= size.width && self.height <= size.height;
        let end = (self.x + self.width as i32, self.y + self.height as i32);
        if is_smaller || screens.iter().any(|s| has(s, end)) {
            return Some(self);
        }
        let (width, height) = (self.width.min(size.width), self.height.min(size.height));
        let x = self.x.clamp(at.x, at.x + (size.width - width) as i32);
        let y = self.y.clamp(at.y, at.y + (size.height - height) as i32);
        Some(Self { x, y, width, height, ..self })
    }

    /// Enough of its title bar is on that screen to take it from there.
    fn is_reachable(&self, Screen { position: at, size }: &Screen) -> bool {
        const HOLD: i32 = 80;
        let (right, bottom) = (at.x + size.width as i32, at.y + size.height as i32);
        self.x + self.width as i32 >= at.x + HOLD
            && self.x + HOLD <= right
            && self.y >= at.y - HOLD / 4
            && self.y + HOLD / 2 <= bottom
    }
}

fn has(Screen { position: at, size }: &Screen, (x, y): (i32, i32)) -> bool {
    (at.x..=at.x + size.width as i32).contains(&x)
        && (at.y..=at.y + size.height as i32).contains(&y)
}

fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window("main")
}

pub(crate) fn bring_to_front(app: &AppHandle) {
    if let Some(v) = main_window(app) {
        let _ = v.unminimize();
        let _ = v.as_ref().show();
        let _ = v.show();
        let _ = v.set_focus();
    }
}

pub(crate) fn show_if_hidden(app: &AppHandle) {
    if main_window(app).is_some_and(|v| !v.is_visible().unwrap_or(false)) {
        bring_to_front(app);
    }
}

pub(crate) fn hide(app: &AppHandle) {
    if let Some(v) = main_window(app) {
        let _ = v.hide();
        rest(&v);
    }
}

/// Only the web view tells the page that nobody looks: hiding its window leaves it drawing.
pub(crate) fn rest(v: &WebviewWindow) {
    let _ = v.as_ref().hide();
}

/// Before it closes, and before an update closes it.
pub(crate) fn remember_place(app: &AppHandle) {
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
    let place = match db.data::<Place>(Key::Window) {
        Some(before) if maximized => Place { maximized, ..before },
        _ => Place { x: at.x, y: at.y, width: size.width, height: size.height, maximized },
    };
    let _ = db.set_data(Key::Window, &place);
}

fn put_back(v: &WebviewWindow, place: Place) -> tauri::Result<()> {
    let screens: Vec<_> = v.available_monitors()?.iter().map(|m| *m.work_area()).collect();
    if let Some(place) = place.on(&screens) {
        v.set_position(PhysicalPosition::new(place.x, place.y))?;
        v.set_size(PhysicalSize::new(place.width, place.height))?;
    }
    if place.maximized { v.maximize() } else { Ok(()) }
}

/// Hidden until it has the color of its theme: "dark", "light" or "system".
pub(crate) fn open(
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
        let one = [screen(0, 0, 1920, 1080)];
        // A maximized or snapped window sits a few pixels outside.
        for place in [at(0, 0), at(-8, -8), at(-1200, 300), at(1800, 1000)] {
            assert_eq!(place.on(&one), Some(place));
        }
        // On a second screen that is no longer there, and with the title bar above the top.
        for place in [at(2400, 100), at(-1340, 100), at(100, -400), at(100, 1070)] {
            assert_eq!(place.on(&one), None, "{place:?}");
        }
        let two = [one[0], screen(1920, 0, 1920, 1080)];
        assert_eq!(at(2400, 100).on(&two), Some(at(2400, 100)));
        assert_eq!(at(100, 100).on(&[]), None);
        // As wide as both, because the person made it so.
        let wide = Place { width: 3000, ..at(100, 100) };
        assert_eq!(wide.on(&two), Some(wide));
    }

    #[test]
    fn one_that_no_longer_fits_comes_back_whole() {
        // A laptop without the big screen it was used with, and with its taskbar on the left.
        let small = [screen(48, 0, 1318, 768)];
        let fitted = |x, y, width, height| Place { x, y, width, height, maximized: false };
        assert_eq!(at(280, 110).on(&small), Some(fitted(48, 0, 1318, 768)));
        let tall = fitted(700, 300, 900, 1000);
        assert_eq!(tall.on(&small), Some(fitted(466, 0, 900, 768)));
        // Maximized, what is kept is the size that it goes back to.
        let maximized = Place { maximized: true, ..at(280, 110) };
        assert!(maximized.on(&small).is_some_and(|p| p.maximized && p.height == 768));
    }

    #[test]
    fn the_first_time_it_fits_in_any_screen() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../../tauri.conf.json")).unwrap();
        let window = &config["app"]["windows"][0];
        assert_eq!(window["preventOverflow"], true);
        // The least that is left of 1920 x 1080 at 200 %, with its taskbar.
        let least = |side: &str| window[side].as_u64().unwrap();
        assert!(least("minWidth") <= 960 && least("minHeight") <= 492);
    }

    fn screen(x: i32, y: i32, width: u32, height: u32) -> Screen {
        PhysicalRect {
            position: PhysicalPosition::new(x, y),
            size: PhysicalSize::new(width, height),
        }
    }

    fn at(x: i32, y: i32) -> Place {
        Place { x, y, width: 1360, height: 860, maximized: false }
    }
}
