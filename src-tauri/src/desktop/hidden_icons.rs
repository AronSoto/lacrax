//! The icons Windows keeps behind an arrow go away when the mouse is on a window with the focus.

use windows::{
    Win32::{
        Foundation::{HWND, POINT, RECT},
        UI::{
            Input::KeyboardAndMouse::{
                GetAsyncKeyState, VIRTUAL_KEY, VK_DOWN, VK_ESCAPE, VK_LBUTTON, VK_RBUTTON, VK_TAB,
                VK_UP,
            },
            WindowsAndMessaging::{
                FindWindowW, GetCursorPos, GetForegroundWindow, GetWindowRect, IsWindowVisible,
            },
        },
    },
    core::{PCWSTR, w},
};

/// What the person does while a menu that has no focus is open.
#[derive(Debug, PartialEq)]
pub enum Move {
    Nothing,
    /// They pressed somewhere else, or Escape.
    Leaves,
    /// They want to go through it with the keyboard.
    Keys,
}

/// Windows 11, and Windows 10.
const PLACES: [PCWSTR; 2] =
    [w!("TopLevelWindowForOverflowXamlIsland"), w!("NotifyIconOverflowWindow")];

const KEYS: [VIRTUAL_KEY; 3] = [VK_DOWN, VK_UP, VK_TAB];

fn area(window: HWND) -> Option<RECT> {
    let mut area = RECT::default();
    unsafe { GetWindowRect(window, &mut area) }.ok().map(|()| area)
}

fn has(area: &RECT, (x, y): (i32, i32)) -> bool {
    (area.left..area.right).contains(&x) && (area.top..area.bottom).contains(&y)
}

/// They are in sight, and this point is among them.
pub fn hold(point: (i32, i32)) -> bool {
    PLACES.into_iter().any(|class| {
        let window = unsafe { FindWindowW(class, PCWSTR::null()) }.unwrap_or_default();
        !window.is_invalid()
            && unsafe { IsWindowVisible(window) }.as_bool()
            && area(window).is_some_and(|area| has(&area, point))
    })
}

/// Down now, or pressed since the last time it was asked.
fn was_pressed(key: VIRTUAL_KEY) -> bool {
    let state = unsafe { GetAsyncKeyState(i32::from(key.0)) };
    state != 0
}

pub struct Watch {
    menu: HWND,
    /// What was in front when it opened.
    front: HWND,
}

impl Watch {
    pub fn new(menu: isize) -> Self {
        // What was pressed to open it is not an answer to it.
        for key in [VK_LBUTTON, VK_RBUTTON, VK_ESCAPE].into_iter().chain(KEYS) {
            was_pressed(key);
        }
        Self { menu: HWND(menu as _), front: unsafe { GetForegroundWindow() } }
    }

    pub fn look(&self) -> Move {
        let clicked = [VK_LBUTTON, VK_RBUTTON].map(was_pressed).contains(&true);
        let mut at = POINT::default();
        let is_out = unsafe { GetCursorPos(&mut at) }.is_ok()
            && area(self.menu).is_some_and(|area| !has(&area, (at.x, at.y)));
        let front = unsafe { GetForegroundWindow() };
        // For a moment, between two windows, there is none.
        let went = !front.is_invalid() && front != self.front && front != self.menu;
        if was_pressed(VK_ESCAPE) || (clicked && is_out) || went {
            Move::Leaves
        } else if KEYS.map(was_pressed).contains(&true) {
            Move::Keys
        } else {
            Move::Nothing
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_edge_belongs_to_one_side_only() {
        let area = RECT { left: 10, top: 20, right: 30, bottom: 40 };
        assert!(has(&area, (10, 20)) && has(&area, (29, 39)));
        assert!(!has(&area, (30, 39)) && !has(&area, (9, 20)) && !has(&area, (10, 40)));
    }
}
