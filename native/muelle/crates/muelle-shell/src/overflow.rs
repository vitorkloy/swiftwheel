//! Opens the notification area's hidden-icons flyout (the taskbar "^").
//!
//! Win+B then Space is not used: with the taskbar ghosted, Win+B focuses the
//! Quick Settings cluster and Space (or the chord itself) opens Win+A. The
//! overflow chevron is invoked through UI Automation or a posted click on
//! `NotifyIconOverflowButton` / `TrayNotifyWnd`. If Windows still will not
//! show its flyout, a local menu lists the icons from NotifyIconSettings.

use std::{
    path::Path,
    time::{Duration, Instant},
};

use windows::{
    Win32::{
        Foundation::{HWND, LPARAM, POINT, RECT, WPARAM},
        Graphics::Gdi::ScreenToClient,
        System::{
            Com::{CLSCTX_INPROC_SERVER, CoCreateInstance},
            Registry::{
                HKEY, HKEY_CURRENT_USER, KEY_READ, RRF_RT_REG_DWORD, RRF_RT_REG_SZ, RegCloseKey,
                RegEnumKeyExW, RegGetValueW, RegOpenKeyExW,
            },
        },
        UI::{
            Accessibility::{
                CUIAutomation, IUIAutomation, IUIAutomationElement, IUIAutomationInvokePattern,
                TreeScope_Descendants, UIA_InvokePatternId,
            },
            WindowsAndMessaging::{
                AppendMenuW, BM_CLICK, CreatePopupMenu, DestroyMenu, EnumChildWindows, EnumWindows,
                FindWindowExW, FindWindowW, GetClassNameW, GetForegroundWindow, GetWindowRect,
                GetWindowTextW, IsIconic, IsWindowVisible, MF_GRAYED, MF_STRING, PostMessageW,
                SMTO_ABORTIFHUNG, SWP_ASYNCWINDOWPOS, SWP_NOACTIVATE, SWP_NOSIZE, SWP_NOZORDER,
                SendMessageTimeoutW, SetForegroundWindow, SetWindowPos, TPM_BOTTOMALIGN,
                TPM_CENTERALIGN, TPM_NONOTIFY, TPM_RETURNCMD,
                TPM_RIGHTBUTTON, TPM_TOPALIGN, TrackPopupMenuEx, WM_LBUTTONDOWN, WM_LBUTTONUP,
                WM_NULL,
            },
        },
    },
    core::{BOOL, HSTRING, PCWSTR, PWSTR, w},
};

use crate::system::UiLanguage;

/// The hidden-icons flyout: Windows 11, then Windows 10.
const OVERFLOW_CLASSES: [PCWSTR; 2] = [
    w!("TopLevelWindowForOverflowXamlIsland"),
    w!("NotifyIconOverflowWindow"),
];
const TRAY: PCWSTR = w!("Shell_TrayWnd");
const TRAY_NOTIFY: PCWSTR = w!("TrayNotifyWnd");
const OVERFLOW_BUTTON: PCWSTR = w!("NotifyIconOverflowButton");
const NATIVE_WAIT: Duration = Duration::from_millis(450);

/// The native overflow flyout, if it is open.
#[must_use]
pub(crate) fn flyout() -> Option<HWND> {
    OVERFLOW_CLASSES.iter().find_map(|&class| {
        // SAFETY: Read-only window lookups.
        unsafe {
            FindWindowW(class, None)
                .ok()
                .filter(|&window| IsWindowVisible(window).as_bool() && !IsIconic(window).as_bool())
        }
    })
}

/// Asks Explorer to open the overflow chevron. `true` once the native flyout
/// is visible. Never synthesizes Win+A or Win+B.
#[must_use]
pub(crate) fn request_native_overflow() -> bool {
    if flyout().is_some() {
        return true;
    }
    invoke_overflow_chevron();
    if wait_for_flyout(NATIVE_WAIT) {
        return true;
    }
    dismiss_quick_settings();
    click_notify_overflow();
    wait_for_flyout(NATIVE_WAIT)
}

/// Closes Quick Settings if our overflow attempt opened it instead.
pub(crate) fn dismiss_quick_settings() {
    if flyout().is_some() {
        return;
    }
    let Some(qs) = quick_settings_window() else {
        return;
    };
    // SAFETY: Escape is sent only while a compact shell flyout we just
    // provoked is in front, so it cannot type into the user's app.
    unsafe {
        if GetForegroundWindow() == qs || IsWindowVisible(qs).as_bool() {
            crate::launcher::tap_escape();
        }
    }
}

/// A local list of hidden tray icons, used when Explorer will not show its
/// own flyout. Returns `true` if the user picked a row (retry native).
pub(crate) fn show_hidden_icons_menu(anchor: (i32, i32), above: bool) -> bool {
    let owner = menu_owner();
    let Some(owner) = owner else {
        return false;
    };
    let names = hidden_notify_icons();
    // SAFETY: The popup is created, shown and destroyed on this thread; the
    // owner is our dock or menu bar.
    unsafe {
        let Ok(menu) = CreatePopupMenu() else {
            return false;
        };
        let title = overflow_menu_title();
        let _ = AppendMenuW(menu, MF_STRING, 1, &HSTRING::from(title));
        if names.is_empty() {
            let _ = AppendMenuW(
                menu,
                MF_STRING | MF_GRAYED,
                0,
                &HSTRING::from(overflow_menu_empty()),
            );
        } else {
            for (index, name) in names.iter().enumerate() {
                let _ = AppendMenuW(
                    menu,
                    MF_STRING,
                    2 + index,
                    &HSTRING::from(name.as_str()),
                );
            }
        }
        crate::launcher::allow_foreground();
        let previous = GetForegroundWindow();
        let _ = SetForegroundWindow(owner);
        let flags = TPM_RETURNCMD | TPM_NONOTIFY | TPM_RIGHTBUTTON | TPM_CENTERALIGN
            | if above {
                TPM_BOTTOMALIGN
            } else {
                TPM_TOPALIGN
            };
        let chosen = TrackPopupMenuEx(menu, flags.0, anchor.0, anchor.1, owner, None);
        let _ = PostMessageW(Some(owner), WM_NULL, WPARAM(0), LPARAM(0));
        let _ = DestroyMenu(menu);
        if GetForegroundWindow() == owner {
            let _ = SetForegroundWindow(previous);
        }
        chosen.0 != 0
    }
}

/// Whether a UIA/IAccessible name refers to the overflow chevron, not Quick
/// Settings or a tray icon.
#[must_use]
pub fn is_overflow_target(name: &str, automation_id: &str, class_name: &str) -> bool {
    let blob = format!("{name}\n{automation_id}\n{class_name}").to_ascii_lowercase();
    if blob.contains("quick")
        || blob.contains("rápid")
        || blob.contains("rapid")
        || blob.contains("control center")
        || blob.contains("volume")
        || blob.contains("network")
        || blob.contains("wifi")
        || blob.contains("ethernet")
        || blob.contains("battery")
        || blob.contains("clock")
        || blob.contains("relógio")
        || blob.contains("relogio")
    {
        return false;
    }
    blob.contains("overflow")
        || blob.contains("hidden icon")
        || blob.contains("ícones ocult")
        || blob.contains("icones ocult")
        || blob.contains("iconos ocult")
        || blob.contains("icônes masqu")
        || blob.contains("icones masqu")
        || blob.contains("icônes cach")
        || blob.contains("ausgeblendete")
        || blob.contains("notifyiconoverflow")
        || name.trim() == "^"
        || name.contains('\u{E70E}')
}

fn wait_for_flyout(timeout: Duration) -> bool {
    let started = Instant::now();
    while started.elapsed() < timeout {
        if flyout().is_some() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    flyout().is_some()
}

fn invoke_overflow_chevron() {
    let Some(tray) = find_class(None, TRAY) else {
        return;
    };
    let notify = find_class(Some(tray), TRAY_NOTIFY);
    if let Some(button) = notify
        .and_then(|parent| find_class(Some(parent), OVERFLOW_BUTTON))
        .or_else(|| find_class(Some(tray), OVERFLOW_BUTTON))
        .or_else(|| {
            child_windows(notify.unwrap_or(tray))
                .into_iter()
                .find(|hwnd| class_name(*hwnd).eq_ignore_ascii_case("NotifyIconOverflowButton"))
        })
    {
        // SAFETY: BM_CLICK on Explorer's overflow button; timeout so a hung
        // shell cannot freeze the dock.
        unsafe {
            let _ = SendMessageTimeoutW(
                button,
                BM_CLICK,
                WPARAM(0),
                LPARAM(0),
                SMTO_ABORTIFHUNG,
                250,
                None,
            );
        }
        if flyout().is_some() {
            return;
        }
    }
    let _ = invoke_overflow_uia(notify.unwrap_or(tray));
    if flyout().is_none() && notify.is_some() {
        let _ = invoke_overflow_uia(tray);
    }
}

fn invoke_overflow_uia(hwnd: HWND) -> bool {
    // SAFETY: COM objects live for this stack frame; Explorer is not injected.
    unsafe {
        let Ok(uia): windows::core::Result<IUIAutomation> =
            CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER)
        else {
            return false;
        };
        let Ok(root) = uia.ElementFromHandle(hwnd) else {
            return false;
        };
        let Ok(condition) = uia.CreateTrueCondition() else {
            return false;
        };
        let Ok(found) = root.FindAll(TreeScope_Descendants, &condition) else {
            return false;
        };
        let Ok(len) = found.Length() else {
            return false;
        };
        let limit = len.min(240);
        for index in 0..limit {
            let Ok(element) = found.GetElement(index) else {
                continue;
            };
            if invoke_if_overflow(&element) {
                return true;
            }
        }
        invoke_if_overflow(&root)
    }
}

fn invoke_if_overflow(element: &IUIAutomationElement) -> bool {
    // SAFETY: COM queries on a live UIA element; failure yields empty strings.
    unsafe {
        let name = element
            .CurrentName()
            .map(|value| value.to_string())
            .unwrap_or_default();
        let automation_id = element
            .CurrentAutomationId()
            .map(|value| value.to_string())
            .unwrap_or_default();
        let class_name = element
            .CurrentClassName()
            .map(|value| value.to_string())
            .unwrap_or_default();
        if !is_overflow_target(&name, &automation_id, &class_name) {
            return false;
        }
        let Ok(invoke) =
            element.GetCurrentPatternAs::<IUIAutomationInvokePattern>(UIA_InvokePatternId)
        else {
            return false;
        };
        invoke.Invoke().is_ok()
    }
}

fn click_notify_overflow() {
    let Some(tray) = find_class(None, TRAY) else {
        return;
    };
    let Some(notify) = find_class(Some(tray), TRAY_NOTIFY) else {
        return;
    };
    let mut rect = RECT::default();
    // SAFETY: `rect` is a valid out parameter for a live tray window.
    if unsafe { GetWindowRect(notify, &mut rect) }.is_err() {
        return;
    }
    // The chevron sits at the left of TrayNotifyWnd on an LTR bottom bar.
    let mut client = POINT {
        x: rect.left + 8,
        y: (rect.top + rect.bottom) / 2,
    };
    unsafe {
        if !ScreenToClient(notify, &mut client).as_bool() {
            return;
        }
        let packed = ((client.y as u16 as u32) << 16) | (client.x as u16 as u32);
        let lparam = LPARAM(packed as isize);
        // MK_LBUTTON = 1. Posted, so WS_EX_TRANSPARENT on the ghosted bar
        // does not swallow the click.
        let _ = PostMessageW(Some(notify), WM_LBUTTONDOWN, WPARAM(1), lparam);
        let _ = PostMessageW(Some(notify), WM_LBUTTONUP, WPARAM(0), lparam);
    }
}

fn find_class(parent: Option<HWND>, class: PCWSTR) -> Option<HWND> {
    // SAFETY: Read-only lookup; a missing class yields Err.
    unsafe {
        if let Some(parent) = parent {
            FindWindowExW(Some(parent), None, class, None).ok()
        } else {
            FindWindowW(class, None).ok()
        }
    }
}

fn child_windows(parent: HWND) -> Vec<HWND> {
    let mut found = Vec::new();
    // SAFETY: The vector lives until EnumChildWindows returns.
    unsafe {
        let _ = EnumChildWindows(
            Some(parent),
            Some(collect_child),
            LPARAM((&raw mut found) as isize),
        );
    }
    found
}

unsafe extern "system" fn collect_child(hwnd: HWND, lparam: LPARAM) -> BOOL {
    // SAFETY: `lparam` is the Vec passed by `child_windows`.
    unsafe {
        (*(lparam.0 as *mut Vec<HWND>)).push(hwnd);
    }
    true.into()
}

fn class_name(hwnd: HWND) -> String {
    let mut buffer = [0u16; 128];
    // SAFETY: The buffer remains alive during the call.
    let len = unsafe { GetClassNameW(hwnd, &mut buffer) };
    String::from_utf16_lossy(&buffer[..len.max(0) as usize])
}

fn window_title(hwnd: HWND) -> String {
    let mut buffer = [0u16; 128];
    let len = unsafe { GetWindowTextW(hwnd, &mut buffer) };
    String::from_utf16_lossy(&buffer[..len.max(0) as usize])
}

fn quick_settings_window() -> Option<HWND> {
    unsafe extern "system" fn collect(hwnd: HWND, found: LPARAM) -> BOOL {
        unsafe {
            if is_quick_settings(hwnd) {
                *(found.0 as *mut HWND) = hwnd;
                return false.into();
            }
        }
        true.into()
    }
    let mut found = HWND(std::ptr::null_mut());
    unsafe {
        let _ = EnumWindows(Some(collect), LPARAM(&raw mut found as isize));
    }
    (!found.is_invalid()).then_some(found)
}

fn is_quick_settings(hwnd: HWND) -> bool {
    if hwnd.is_invalid() {
        return false;
    }
    if !unsafe { IsWindowVisible(hwnd).as_bool() } {
        return false;
    }
    let title = window_title(hwnd).to_ascii_lowercase();
    if title.contains("quick settings")
        || title.contains("configurações rápidas")
        || title.contains("configuracoes rapidas")
        || title.contains("configuración rápida")
        || title.contains("configuracion rapida")
    {
        return true;
    }
    let mut rect = RECT::default();
    if unsafe { GetWindowRect(hwnd, &mut rect) }.is_err() {
        return false;
    }
    let width = rect.right - rect.left;
    let height = rect.bottom - rect.top;
    // Start is tall; Quick Settings is a compact corner flyout.
    let compact = (220..640).contains(&width) && (180..900).contains(&height);
    if !compact {
        return false;
    }
    let class = class_name(hwnd);
    class.contains("CoreWindow") || class.contains("Xaml_WindowedPopup")
}

fn menu_owner() -> Option<HWND> {
    unsafe {
        FindWindowW(crate::dock_link::DOCK_WINDOW_CLASS, None)
            .ok()
            .or_else(|| FindWindowW(w!("MuelleMenuBar"), None).ok())
    }
}

fn overflow_menu_title() -> &'static str {
    match crate::system::ui_language() {
        UiLanguage::Portuguese => "Mostrar ícones ocultos",
        UiLanguage::Spanish => "Mostrar iconos ocultos",
        UiLanguage::French => "Afficher les icônes masquées",
        _ => "Show hidden icons",
    }
}

fn overflow_menu_empty() -> &'static str {
    match crate::system::ui_language() {
        UiLanguage::Portuguese => "Nenhum ícone oculto",
        UiLanguage::Spanish => "Ningún icono oculto",
        UiLanguage::French => "Aucune icône masquée",
        _ => "No hidden icons",
    }
}

/// Promoted = 1 is on the taskbar; 0 (or missing) sits in the overflow.
fn hidden_notify_icons() -> Vec<String> {
    use std::mem::size_of;

    let mut names = Vec::new();
    let mut key = HKEY::default();
    // SAFETY: Read-only registry walk; every opened key is closed.
    unsafe {
        if RegOpenKeyExW(
            HKEY_CURRENT_USER,
            w!("Control Panel\\NotifyIconSettings"),
            None,
            KEY_READ,
            &mut key,
        )
        .is_err()
        {
            return names;
        }
        let mut index = 0;
        loop {
            let mut name = [0u16; 256];
            let mut len = name.len() as u32;
            if RegEnumKeyExW(
                key,
                index,
                Some(PWSTR(name.as_mut_ptr())),
                &mut len,
                None,
                None,
                None,
                None,
            )
            .is_err()
            {
                break;
            }
            index += 1;
            let mut promoted = 1u32;
            let mut size = size_of::<u32>() as u32;
            let has_promoted = RegGetValueW(
                key,
                PCWSTR(name.as_ptr()),
                w!("IsPromoted"),
                RRF_RT_REG_DWORD,
                None,
                Some((&raw mut promoted).cast()),
                Some(&mut size),
            )
            .is_ok();
            if has_promoted && promoted != 0 {
                continue;
            }
            if let Some(label) = notify_icon_label(key, PCWSTR(name.as_ptr())) {
                if !names.iter().any(|existing| existing == &label) {
                    names.push(label);
                }
            }
        }
        let _ = RegCloseKey(key);
    }
    names
}

fn notify_icon_label(key: HKEY, subkey: PCWSTR) -> Option<String> {
    let tooltip = registry_sz(key, subkey, w!("InitialTooltip"));
    if let Some(text) = tooltip.filter(|value| !value.trim().is_empty()) {
        return Some(text);
    }
    let path = registry_sz(key, subkey, w!("ExecutablePath"))?;
    let stem = Path::new(&path)
        .file_stem()
        .and_then(|stem| stem.to_str())
        .filter(|stem| !stem.is_empty())?;
    Some(stem.to_string())
}

fn registry_sz(key: HKEY, subkey: PCWSTR, value: windows::core::PCWSTR) -> Option<String> {
    let mut buffer = [0u16; 520];
    let mut size = (buffer.len() * 2) as u32;
    // SAFETY: Read-only; `buffer` lives for the call.
    if unsafe {
        RegGetValueW(
            key,
            subkey,
            value,
            RRF_RT_REG_SZ,
            None,
            Some(buffer.as_mut_ptr().cast()),
            Some(&mut size),
        )
    }
    .is_err()
    {
        return None;
    }
    let chars = (size as usize / 2).saturating_sub(1).min(buffer.len());
    let text = String::from_utf16_lossy(&buffer[..chars]);
    (!text.is_empty()).then_some(text)
}

/// Repositions a native overflow flyout under or above the chevron that
/// opened it.
pub(crate) fn place_flyout(flyout: HWND, (center, edge): (i32, i32), above: bool) {
    let Some(monitor) = crate::system::monitor_at(POINT { x: center, y: edge })
        .or_else(crate::system::primary_monitor)
    else {
        return;
    };
    let mut rect = RECT::default();
    if unsafe { GetWindowRect(flyout, &mut rect) }.is_err() {
        return;
    }
    let width = rect.right - rect.left;
    let height = rect.bottom - rect.top;
    let screen = monitor.screen;
    const GAP: i32 = 6;
    let left = (center - width / 2).clamp(
        screen.left + GAP,
        (screen.right - GAP - width).max(screen.left),
    );
    let top = if above {
        (edge - GAP - height).max(screen.top)
    } else {
        edge + GAP
    };
    if (rect.left, rect.top) == (left, top) {
        return;
    }
    unsafe {
        let _ = SetWindowPos(
            flyout,
            None,
            left,
            top,
            0,
            0,
            SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS,
        );
    }
}

#[cfg(test)]
mod tests {
    use super::is_overflow_target;

    #[test]
    fn overflow_names_match_and_quick_settings_do_not() {
        assert!(is_overflow_target("Show Hidden Icons", "", ""));
        assert!(is_overflow_target("Mostrar ícones ocultos", "", ""));
        assert!(is_overflow_target("Mostrar iconos ocultos", "", ""));
        assert!(is_overflow_target("Afficher les icônes masquées", "", ""));
        assert!(is_overflow_target("^", "", ""));
        assert!(is_overflow_target("\u{E70E}", "", ""));
        assert!(is_overflow_target("", "SystemTray.OverflowButton", ""));
        assert!(is_overflow_target("", "", "NotifyIconOverflowButton"));
        assert!(!is_overflow_target("Quick settings", "", ""));
        assert!(!is_overflow_target("Configurações rápidas", "", ""));
        assert!(!is_overflow_target("Network", "", ""));
        assert!(!is_overflow_target("Volume", "SystemTray.Volume", ""));
    }
}
