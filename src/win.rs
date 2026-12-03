//! Thin, safe wrappers around the parts of Win32 we actually need.
#![allow(dead_code)]

use std::ffi::{OsStr, OsString};
use std::os::windows::ffi::{OsStrExt, OsStringExt};
use std::path::{Path, PathBuf};

use windows::core::PCWSTR;
use windows::Win32::Foundation::{CloseHandle, HANDLE, HWND};
use windows::Win32::Security::{GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY};
use windows::Win32::System::Console::{AllocConsole, AttachConsole};
use windows::Win32::System::Threading::{
    GetCurrentProcess, OpenProcess, OpenProcessToken, QueryFullProcessImageNameW, TerminateProcess,
    PROCESS_NAME_FORMAT, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE,
};
use windows::Win32::UI::Shell::{
    ShellExecuteExW, SHFileOperationW, SHFILEOPSTRUCTW, FO_DELETE, FOF_ALLOWUNDO,
    FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT, FOF_WANTNUKEWARNING, SHELLEXECUTEINFOW,
};

pub fn wide(s: &OsStr) -> Vec<u16> {
    s.encode_wide().chain(std::iter::once(0)).collect()
}

pub fn is_elevated() -> bool {
    unsafe {
        let mut token = HANDLE::default();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token).is_err() {
            return false;
        }
        let mut elevation = TOKEN_ELEVATION::default();
        let mut len = 0u32;
        let ok = GetTokenInformation(
            token,
            TokenElevation,
            Some(&mut elevation as *mut _ as *mut std::ffi::c_void),
            std::mem::size_of::<TOKEN_ELEVATION>() as u32,
            &mut len,
        )
        .is_ok();
        let _ = CloseHandle(token);
        ok && elevation.TokenIsElevated != 0
    }
}

/// Re-launch this executable through the UAC consent prompt.
pub fn relaunch_elevated() -> bool {
    relaunch_elevated_with(&[])
}

/// Re-launch elevated, carrying the arguments this run was started with, so a
/// setup run keeps being a setup run after the consent prompt. The child also
/// gets an `--elevated` marker: without it a declined UAC prompt that still
/// reported success would loop forever between parent and child.
pub fn relaunch_elevated_with(args: &[String]) -> bool {
    let exe = match std::env::current_exe() {
        Ok(p) => p,
        Err(_) => return false,
    };
    let mut params = args.to_vec();
    if !params.iter().any(|a| a == "--elevated") {
        params.push("--elevated".to_string());
    }
    let joined = params
        .iter()
        .map(|a| {
            if a.contains(' ') || a.is_empty() {
                format!("\"{a}\"")
            } else {
                a.clone()
            }
        })
        .collect::<Vec<_>>()
        .join(" ");
    let verb = wide(OsStr::new("runas"));
    let file = wide(exe.as_os_str());
    let param_w = wide(OsStr::new(&joined));
    unsafe {
        let mut info = SHELLEXECUTEINFOW {
            cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
            lpVerb: PCWSTR(verb.as_ptr()),
            lpFile: PCWSTR(file.as_ptr()),
            lpParameters: if joined.is_empty() {
                PCWSTR::null()
            } else {
                PCWSTR(param_w.as_ptr())
            },
            nShow: 1,
            ..Default::default()
        };
        ShellExecuteExW(&mut info).is_ok()
    }
}

/// Move a path into the recycle bin (recoverable) instead of hard deleting it.
pub fn recycle(path: &Path) -> bool {
    let mut from: Vec<u16> = path.as_os_str().encode_wide().collect();
    from.push(0);
    from.push(0);
    let mut op = SHFILEOPSTRUCTW {
        wFunc: FO_DELETE,
        pFrom: PCWSTR(from.as_ptr()),
        fFlags: (FOF_ALLOWUNDO.0 | FOF_NOCONFIRMATION.0 | FOF_SILENT.0 | FOF_NOERRORUI.0
            | FOF_WANTNUKEWARNING.0) as u16,
        ..Default::default()
    };
    unsafe { SHFileOperationW(&mut op as *mut _) == 0 }
}

/// Every process whose executable lives under `root` - the usual reason a
/// directory refuses to delete.
pub fn processes_under(root: &Path) -> Vec<(u32, PathBuf)> {
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };
    let mut found = Vec::new();
    let root_lower = root.to_string_lossy().to_lowercase();
    if root_lower.is_empty() {
        return found;
    }
    unsafe {
        let snap = match CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) {
            Ok(h) => h,
            Err(_) => return found,
        };
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        if Process32FirstW(snap, &mut entry).is_ok() {
            loop {
                let pid = entry.th32ProcessID;
                if pid > 4 {
                    if let Some(path) = process_image(pid) {
                        if path.to_string_lossy().to_lowercase().starts_with(&root_lower) {
                            found.push((pid, path));
                        }
                    }
                }
                if Process32NextW(snap, &mut entry).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snap);
    }
    found
}

pub fn process_image(pid: u32) -> Option<PathBuf> {
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut buf = vec![0u16; 1024];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(
            handle,
            PROCESS_NAME_FORMAT(0),
            windows::core::PWSTR(buf.as_mut_ptr()),
            &mut len,
        )
        .is_ok();
        let _ = CloseHandle(handle);
        if !ok || len == 0 {
            return None;
        }
        buf.truncate(len as usize);
        Some(PathBuf::from(OsString::from_wide(&buf)))
    }
}

pub fn terminate_pid(pid: u32) -> bool {
    unsafe {
        match OpenProcess(PROCESS_TERMINATE, false, pid) {
            Ok(h) => {
                let ok = TerminateProcess(h, 1).is_ok();
                let _ = CloseHandle(h);
                ok
            }
            Err(_) => false,
        }
    }
}

/// A window-less spawn so console tools never flash a black box on screen.
pub fn hide_console(cmd: &mut std::process::Command) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    cmd.creation_flags(CREATE_NO_WINDOW);
}

pub fn no_window_hwnd() -> HWND {
    HWND(std::ptr::null_mut())
}
/// A GUI-subsystem binary has no console of its own, so `println!` from a
/// `--cli` run would go nowhere. Attaching to the parent's console makes the
/// headless mode print like a normal console tool even in release builds.
pub fn attach_parent_console() {
    const ATTACH_PARENT_PROCESS: u32 = 0xFFFF_FFFF;
    unsafe {
        if !AttachConsole(ATTACH_PARENT_PROCESS).is_ok() {
            let _ = AllocConsole();
        }
    }
}

/// Every process whose image name contains `needle` (case-insensitive).
/// Forced uninstall needs this: a vendor app often runs from a shared vendor
/// folder, so "under the install dir" misses the tray agent holding a lock.
pub fn processes_named(needle: &str) -> Vec<(u32, PathBuf)> {
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };
    let mut found = Vec::new();
    let needle = needle.to_lowercase();
    if needle.len() < 3 {
        return found;
    }
    unsafe {
        let snap = match CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) {
            Ok(h) => h,
            Err(_) => return found,
        };
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        if Process32FirstW(snap, &mut entry).is_ok() {
            loop {
                let pid = entry.th32ProcessID;
                // Never target ourselves: a forced uninstall of an app whose name
                // matches this tool's own would otherwise terminate this very
                // process halfway through the job.
                if pid > 4 && pid != std::process::id() {
                    let exe_name: String = entry
                        .szExeFile
                        .iter()
                        .take_while(|c| **c != 0)
                        .map(|c| char::from_u32(*c as u32).unwrap_or('?'))
                        .collect();
                    if exe_name.to_lowercase().contains(&needle) {
                        if let Some(path) = process_image(pid) {
                            found.push((pid, path));
                        }
                    }
                }
                if Process32NextW(snap, &mut entry).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snap);
    }
    found
}

/// Ask the kernel to delete a path during the next boot, before any user-mode
/// code can re-lock it. This is how a forced uninstall beats a file that is
/// held open right now: MoveFileExW with MOVEFILE_DELAY_UNTIL_REBOOT.
pub fn schedule_delete_on_reboot(path: &Path) -> bool {
    use windows::Win32::Storage::FileSystem::{MoveFileExW, MOVEFILE_DELAY_UNTIL_REBOOT};
    let w = wide(path.as_os_str());
    unsafe {
        MoveFileExW(
            PCWSTR(w.as_ptr()),
            PCWSTR(std::ptr::null()),
            MOVEFILE_DELAY_UNTIL_REBOOT,
        )
        .is_ok()
    }
}

/// Restart Explorer so a removed Start Menu entry disappears from the live UI.
pub fn refresh_shell() {
    let mut cmd = std::process::Command::new("cmd.exe");
    cmd.args(["/C", "taskkill /f /im explorer.exe >nul 2>&1 & start explorer.exe"]);
    hide_console(&mut cmd);
    let _ = cmd.status();
}