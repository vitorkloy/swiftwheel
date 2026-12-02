//! Clock, network, volume, battery and tray overflow on the right of the dock.
//!
//! Replaces the Windows taskbar status corner while the dock is running.
//! Clicks open the native flyouts (Win+N, Win+A, overflow chevron); nothing
//! here is a reimplemented panel. The clock is rewritten once a minute;
//! network and volume arrive through Windows callbacks, battery through
//! power broadcasts. The `^` never sends Win+A: the press action is kept
//! through release, and overflow is invoked on Explorer's chevron.

use std::time::{Duration, Instant};

use anyhow::Result;
use muelle_core::{
    frame::{DockEdge, Frame},
    layout::{Layout, Metrics, Rect},
};
use muelle_shell::{
    launcher, status,
    system::{self, Battery},
};
use windows::{
    UI::{
        Color,
        Composition::{ContainerVisual, SpriteVisual},
    },
    Win32::Foundation::{POINT, RECT},
};
use windows_numerics::{Vector2, Vector3};

use crate::{
    appearance::Look,
    gfx::{Gfx, Ink, LabelBrush},
};

mod glyph {
    pub const ETHERNET: char = '\u{E839}';
    pub const OFFLINE: char = '\u{F384}';
    pub const VOLUME: [char; 4] = ['\u{E992}', '\u{E993}', '\u{E994}', '\u{E995}'];
    pub const MUTE: char = '\u{E74F}';
    pub const HIDDEN_ICONS: char = '\u{E70E}';
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Action {
    Clock,
    QuickSettings,
    Overflow,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Placement {
    pub bounds: RECT,
}

#[derive(Clone, PartialEq)]
struct Snapshot {
    light: bool,
    scale: f32,
    time: String,
    date: String,
    network: status::Network,
    volume: Option<status::Volume>,
    battery: Option<Battery>,
}

pub struct Cluster {
    root: Option<ContainerVisual>,
    network_watch: Option<status::NetworkWatch>,
    audio: Option<status::AudioWatch>,
    snapshot: Option<Snapshot>,
    zones: Vec<(f32, f32, Action)>,
    placement: Option<Placement>,
    width: f32,
    height: f32,
    logged_error: Option<Instant>,
}

impl Default for Cluster {
    fn default() -> Self {
        Self {
            root: None,
            network_watch: None,
            audio: None,
            snapshot: None,
            zones: Vec::new(),
            placement: None,
            width: 0.0,
            height: 0.0,
            logged_error: None,
        }
    }
}

/// `IClosable` composition objects return this after `DesktopWindowTarget::SetRoot`
/// replaces the previous tree (RO_E_CLOSED).
const RO_E_CLOSED: windows::core::HRESULT = windows::core::HRESULT(0x8000_0013_u32 as i32);

#[must_use]
pub fn composition_closed(error: &anyhow::Error) -> bool {
    error.chain().any(|cause| {
        cause
            .downcast_ref::<windows::core::Error>()
            .is_some_and(|err| err.code() == RO_E_CLOSED)
            || cause.to_string().contains("0x80000013")
            || cause.to_string().contains("already been closed")
    })
}

fn length(icon: f32, edge: DockEdge) -> f32 {
    icon * if edge.is_vertical() { 3.0 } else { 5.6 }
}

/// Reserve trailing glass for the status cluster. Not an app slot, so drag
/// ids, previews and magnification stay on the roster.
pub fn reserve(layout: &mut Layout, metrics: &Metrics, edge: DockEdge) {
    layout.width += length(metrics.icon, edge)
        + if layout.slots.is_empty() {
            0.0
        } else {
            metrics.gap
        };
}

pub fn place(frame: Frame, layout: &Layout, icon: f32, right: f32, slide: f32) -> Option<Placement> {
    if !icon.is_finite() || icon < 1.0 || !right.is_finite() || !slide.is_finite() {
        return None;
    }
    let padding = (layout.height - icon) / 2.0;
    let width = length(icon, frame.edge);
    let rect = frame.rect(Rect {
        x: right - padding - width,
        y: padding,
        width,
        height: icon,
    });
    let (dx, dy) = frame.outward(slide);
    Some(Placement {
        bounds: RECT {
            left: (rect.x + dx).round() as i32,
            top: (rect.y + dy).round() as i32,
            right: (rect.x + dx).round() as i32 + rect.width.round() as i32,
            bottom: (rect.y + dy).round() as i32 + rect.height.round() as i32,
        },
    })
}

impl Cluster {
    pub fn watch(&mut self, hwnd: isize, message: u32) {
        if self.network_watch.is_none() {
            self.network_watch = status::NetworkWatch::new(hwnd, message);
        }
        if self.audio.is_none() {
            self.audio = status::AudioWatch::new(hwnd, message);
        }
    }

    pub fn contains(&self, point: POINT) -> bool {
        self.placement.is_some_and(|place| {
            point.x >= place.bounds.left
                && point.x < place.bounds.right
                && point.y >= place.bounds.top
                && point.y < place.bounds.bottom
        })
    }

    pub fn hit(&self, point: POINT) -> Option<Action> {
        let place = self.placement?;
        if !self.contains(point) {
            return None;
        }
        let x = (point.x - place.bounds.left) as f32;
        self.zones
            .iter()
            .find(|(left, right, _)| x >= *left && x < *right)
            .map(|(_, _, action)| *action)
    }

    /// Fires the action taken on press. Release must not re-hit: the `^` is
    /// a few pixels from Wi-Fi, and a 2 px slip would open Quick Settings.
    pub fn click_action(&self, action: Action) {
        match action {
            Action::Clock => launcher::open_notifications(),
            Action::QuickSettings => launcher::open_quick_settings(),
            Action::Overflow => {
                let anchor = self.overflow_anchor();
                launcher::toggle_hidden_icons_above(anchor);
            }
        }
    }

    fn overflow_anchor(&self) -> (i32, i32) {
        let Some(place) = self.placement else {
            return (0, 0);
        };
        if let Some((left, right, _)) = self
            .zones
            .iter()
            .find(|(_, _, action)| *action == Action::Overflow)
        {
            (
                place.bounds.left + ((*left + *right) / 2.0).round() as i32,
                place.bounds.top,
            )
        } else {
            (place.bounds.left + 16, place.bounds.top)
        }
    }

    pub fn note_press(&self) {
        launcher::note_menu_bar_press();
    }

    /// Drop every composition object. `SetRoot` on the dock target closes the
    /// previous tree, so a reused `root` is already disposed (0x80000013).
    pub fn forget_tree(&mut self) {
        self.root = None;
        self.snapshot = None;
        self.zones.clear();
    }

    /// Log a cluster failure at most once per half-minute so a closed visual
    /// cannot fill `muelle.log` every frame.
    pub fn note_error(&mut self, error: &anyhow::Error) {
        let now = Instant::now();
        if self
            .logged_error
            .is_some_and(|seen| now.saturating_duration_since(seen) < Duration::from_secs(30))
        {
            return;
        }
        self.logged_error = Some(now);
        muelle_shell::log::line(&format!("estado de la dock: {error:#}"));
    }

    /// Parent a **new** cluster visual under the dock scene after a rebuild.
    /// Never reuse `self.root`: `target.SetRoot` disposes the old tree.
    pub fn attach(&mut self, gfx: &Gfx, scene: &windows::UI::Composition::ContainerVisual) -> Result<()> {
        self.forget_tree();
        let root = gfx.compositor.CreateContainerVisual()?;
        scene.Children()?.InsertAtTop(&root)?;
        self.root = Some(root);
        Ok(())
    }

    pub fn set_placement(&mut self, placement: Option<Placement>) {
        self.placement = placement;
        if let (Some(root), Some(place)) = (&self.root, placement) {
            let _ = root.SetOffset(Vector3 {
                X: 0.0,
                Y: 0.0,
                Z: 0.0,
            });
            let _ = root.SetSize(Vector2 {
                X: (place.bounds.right - place.bounds.left).max(1) as f32,
                Y: (place.bounds.bottom - place.bounds.top).max(1) as f32,
            });
            // Screen placement is applied by the caller through the scene
            // frame; keep size for hit testing even if offset is rewritten.
            let _ = (root, place);
        }
    }

    pub fn paint(
        &mut self,
        gfx: &Gfx,
        look: Look,
        scale: f32,
        window_rect: Rect,
    ) -> Result<()> {
        let snapshot = Snapshot {
            light: look.light,
            scale,
            time: clock_time(),
            date: clock_date(),
            network: status::network(),
            volume: self.audio.as_mut().and_then(status::AudioWatch::volume),
            battery: system::battery(),
        };
        if self.snapshot.as_ref() == Some(&snapshot)
            && self.root.is_some()
            && (self.width - window_rect.width).abs() < 0.5
            && (self.height - window_rect.height).abs() < 0.5
        {
            self.place_root(window_rect);
            return Ok(());
        }
        match self.rebuild(gfx, &snapshot, window_rect) {
            Ok(()) => {
                self.snapshot = Some(snapshot);
                Ok(())
            }
            Err(error) if composition_closed(&error) => {
                self.forget_tree();
                Err(error)
            }
            Err(error) => Err(error),
        }
    }

    fn place_root(&self, rect: Rect) {
        if let Some(root) = &self.root {
            let _ = root.SetOffset(Vector3 {
                X: rect.x.round(),
                Y: rect.y.round(),
                Z: 0.0,
            });
            let _ = root.SetSize(Vector2 {
                X: rect.width.round().max(1.0),
                Y: rect.height.round().max(1.0),
            });
        }
    }

    fn glyph_or_text(
        gfx: &Gfx,
        symbol: char,
        fallback: &str,
        scale: f32,
        ink: Ink,
    ) -> Option<LabelBrush> {
        gfx.glyph_brush(&[(symbol, 1.0)], scale, ink)
            .ok()
            .or_else(|| gfx.text_brush_sized(fallback, scale, 12.0, true, ink).ok())
    }

    fn rebuild(
        &mut self,
        gfx: &Gfx,
        snapshot: &Snapshot,
        window_rect: Rect,
    ) -> Result<()> {
        let root = match &self.root {
            Some(root) => root.clone(),
            None => {
                let root = gfx.compositor.CreateContainerVisual()?;
                self.root = Some(root.clone());
                root
            }
        };
        let layers = root.Children()?;
        layers.RemoveAll()?;
        let ink = if snapshot.light { Ink::Dark } else { Ink::Light };
        let scale = snapshot.scale;
        let px = |logical: f32| (logical * scale).round();
        let height = window_rect.height.max(1.0);

        // Glyph fonts are missing on some Server SKUs; never fail the whole
        // cluster — fall back to Segoe UI text so the reserved glass is not empty.
        let mut items: Vec<(LabelBrush, Action)> = Vec::new();
        if let Some(brush) = Self::glyph_or_text(gfx, glyph::HIDDEN_ICONS, "^", scale, ink) {
            items.push((brush, Action::Overflow));
        }
        match snapshot.network {
            status::Network::Wifi { bars, has_internet } => {
                if let Some(brush) = gfx
                    .wifi_brush(bars, has_internet, scale, ink)
                    .ok()
                    .or_else(|| gfx.text_brush_sized("Wi-Fi", scale, 10.0, true, ink).ok())
                {
                    items.push((brush, Action::QuickSettings));
                }
            }
            status::Network::Ethernet => {
                if let Some(brush) = Self::glyph_or_text(gfx, glyph::ETHERNET, "LAN", scale, ink) {
                    items.push((brush, Action::QuickSettings));
                }
            }
            status::Network::Offline => {
                if let Some(brush) = Self::glyph_or_text(gfx, glyph::OFFLINE, "Net", scale, ink) {
                    items.push((brush, Action::QuickSettings));
                }
            }
        }
        if let Some(volume) = snapshot.volume {
            let speaker = if volume.muted {
                glyph::MUTE
            } else {
                glyph::VOLUME[usize::from(volume.level.min(3))]
            };
            let fallback = if volume.muted { "Mute" } else { "Vol" };
            if let Some(brush) = Self::glyph_or_text(gfx, speaker, fallback, scale, ink) {
                items.push((brush, Action::QuickSettings));
            }
        }
        if let Some(battery) = snapshot.battery {
            let label = format!("{}%", battery.percent);
            if let Some(brush) = gfx
                .battery_brush(
                    battery.percent,
                    battery.charging,
                    battery.saver,
                    scale,
                    ink,
                )
                .ok()
                .or_else(|| gfx.text_brush_sized(&label, scale, 10.0, true, ink).ok())
            {
                items.push((brush, Action::QuickSettings));
            }
        }

        let time_text = if snapshot.time.is_empty() {
            "00:00"
        } else {
            snapshot.time.as_str()
        };
        let date_text = if snapshot.date.is_empty() {
            "—"
        } else {
            snapshot.date.as_str()
        };
        let time = gfx
            .text_brush_sized(time_text, scale, 12.0, true, ink)
            .or_else(|_| gfx.text_brush_sized(time_text, scale, 11.0, true, ink))?;
        let date = gfx
            .text_brush_sized(date_text, scale, 9.0, false, ink)
            .or_else(|_| gfx.text_brush_sized(date_text, scale, 11.0, true, ink))?;
        let clock_width = time.width.max(date.width);
        let clock_height = time.height + date.height;

        let gap = px(6.0);
        let pad = px(4.0);
        let divider_w = px(1.0).max(1.0);
        let mut cursor = pad + divider_w + gap;
        self.zones.clear();

        let place_sprite = |layers: &windows::UI::Composition::VisualCollection,
                            item: &LabelBrush,
                            left: f32,
                            top: f32|
         -> Result<SpriteVisual> {
            let visual = gfx.compositor.CreateSpriteVisual()?;
            visual.SetSize(Vector2 {
                X: item.width,
                Y: item.height,
            })?;
            visual.SetOffset(Vector3 {
                X: left.round(),
                Y: top.round(),
                Z: 0.0,
            })?;
            visual.SetBrush(&item.brush)?;
            layers.InsertAtTop(&visual)?;
            Ok(visual)
        };

        let divider = gfx.compositor.CreateSpriteVisual()?;
        divider.SetSize(Vector2 {
            X: divider_w,
            Y: (height * 0.62).round().max(1.0),
        })?;
        divider.SetOffset(Vector3 {
            X: pad.round(),
            Y: ((height - height * 0.62) / 2.0).round(),
            Z: 0.0,
        })?;
        let ink_color = if snapshot.light {
            Color {
                A: 56,
                R: 0,
                G: 0,
                B: 0,
            }
        } else {
            Color {
                A: 64,
                R: 255,
                G: 255,
                B: 255,
            }
        };
        divider.SetBrush(&gfx.compositor.CreateColorBrushWithColor(ink_color)?)?;
        layers.InsertAtTop(&divider)?;

        for (index, (item, action)) in items.iter().enumerate() {
            let top = ((height - item.height) / 2.0).max(0.0);
            place_sprite(&layers, item, cursor, top)?;
            let left = if index == 0 { 0.0 } else { cursor - px(2.0) };
            let right = if *action == Action::Overflow {
                cursor + item.width.max(px(18.0)) + gap * 0.5
            } else {
                cursor + item.width + px(2.0)
            };
            self.zones.push((left, right, *action));
            cursor += item.width + gap;
        }

        let clock_top = ((height - clock_height) / 2.0).max(0.0);
        let time_left = cursor + (clock_width - time.width) / 2.0;
        let date_left = cursor + (clock_width - date.width) / 2.0;
        place_sprite(&layers, &time, time_left, clock_top)?;
        place_sprite(&layers, &date, date_left, clock_top + time.height)?;
        self.zones
            .push((cursor - px(2.0), cursor + clock_width + pad, Action::Clock));

        self.width = cursor + clock_width + pad;
        self.height = height;
        self.place_root(window_rect);
        Ok(())
    }
}

fn format_locale(date: bool) -> String {
    use windows::Win32::Globalization::{GetDateFormatEx, GetTimeFormatEx, TIME_NOSECONDS};
    use windows::Win32::System::SystemInformation::GetLocalTime;
    let mut buffer = [0u16; 64];
    // SAFETY: `buffer` lives for the call; 0.62 GetLocalTime returns SYSTEMTIME.
    let now = unsafe { GetLocalTime() };
    let len = unsafe {
        if date {
            GetDateFormatEx(
                None,
                Default::default(),
                None,
                windows::core::w!("ddd d MMM"),
                Some(&mut buffer),
                None,
            )
        } else {
            GetTimeFormatEx(
                None,
                TIME_NOSECONDS,
                None,
                None,
                Some(&mut buffer),
            )
        }
    };
    let written = len as i32;
    let text = if written > 1 {
        String::from_utf16_lossy(&buffer[..(written as usize - 1).min(buffer.len())])
    } else {
        String::new()
    };
    if !text.is_empty() {
        return text;
    }
    if date {
        format!("{:02}/{:02}", now.wDay, now.wMonth)
    } else {
        format!("{:02}:{:02}", now.wHour, now.wMinute)
    }
}

fn clock_time() -> String {
    format_locale(false)
}

fn clock_date() -> String {
    format_locale(true)
}

/// Milliseconds until the next local minute, so the clock is rewritten then
/// rather than on a drifting 60 s interval.
#[must_use]
pub fn millis_until_next_minute() -> u32 {
    use windows::Win32::System::SystemInformation::GetLocalTime;
    // SAFETY: no arguments; returns the local SYSTEMTIME (windows 0.62).
    let now = unsafe { GetLocalTime() };
    let elapsed = u32::from(now.wSecond) * 1000 + u32::from(now.wMilliseconds);
    (60_000 - elapsed).max(1)
}

#[cfg(test)]
mod tests {
    use super::*;
    use muelle_core::layout::{ItemKind, layout};

    #[test]
    fn status_reserve_grows_the_trailing_width_not_the_slots() {
        let metrics = Metrics::DEFAULT;
        let mut dock = layout(&[ItemKind::Icon, ItemKind::Separator, ItemKind::Icon], &metrics);
        let slots = dock.slots.len();
        let before = dock.width;
        reserve(&mut dock, &metrics, DockEdge::Bottom);
        assert_eq!(dock.slots.len(), slots);
        assert!(dock.width > before);
    }

    #[test]
    fn clock_fallback_is_never_empty() {
        let time = clock_time();
        let date = clock_date();
        assert!(!time.is_empty(), "time {time:?}");
        assert!(!date.is_empty(), "date {date:?}");
        assert!(time.contains(':') || time.chars().any(|c| c.is_ascii_digit()));
    }

    #[test]
    fn composition_closed_matches_ro_e_closed_text() {
        let error = anyhow::anyhow!("estado: The given object has already been closed / disposed (0x80000013)");
        assert!(composition_closed(&error));
        assert!(!composition_closed(&anyhow::anyhow!("wifi offline")));
    }

    #[test]
    fn overflow_hit_is_left_of_quick_settings_and_anchor_is_the_chevron() {
        let mut cluster = Cluster::default();
        cluster.placement = Some(Placement {
            bounds: RECT {
                left: 100,
                top: 10,
                right: 300,
                bottom: 50,
            },
        });
        cluster.zones = vec![
            (0.0, 24.0, Action::Overflow),
            (26.0, 80.0, Action::QuickSettings),
            (80.0, 200.0, Action::Clock),
        ];
        assert_eq!(
            cluster.hit(POINT { x: 108, y: 20 }),
            Some(Action::Overflow)
        );
        assert_eq!(
            cluster.hit(POINT { x: 140, y: 20 }),
            Some(Action::QuickSettings)
        );
        let (cx, cy) = cluster.overflow_anchor();
        assert_eq!(cy, 10);
        assert!(cx >= 100 && cx <= 124, "chevron centre {cx}");
    }
}
