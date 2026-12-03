//! Explicit, read-only update check. Neither the manifest nor IPC supplies a URL.
use serde::{Deserialize, Serialize};
use std::ffi::c_void;
use std::time::{Duration, Instant};
use windows::core::{w, PCWSTR};
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

const MAX_BYTES: usize = 64 * 1024;
const TIMEOUT: Duration = Duration::from_secs(10);
const DOWNLOAD_URL: &str = "https://uninstaller.abuc0de.com/";

#[derive(Deserialize)]
struct Manifest {
    version: String,
    #[serde(default)]
    release_notes: String,
}

#[derive(Serialize)]
pub struct UpdateResult {
    current_version: String,
    latest_version: String,
    update_available: bool,
    release_notes: String,
}

// Stable x.y.z only. Reject ambiguous versions rather than guessing precedence.
fn parse_version(input: &str) -> Result<[u64; 3], String> {
    let mut out = [0; 3];
    let parts: Vec<_> = input.split('.').collect();
    if parts.len() != 3 {
        return Err("Invalid update version".into());
    }
    for (i, p) in parts.iter().enumerate() {
        if p.is_empty()
            || (p.len() > 1 && p.starts_with('0'))
            || !p.bytes().all(|b| b.is_ascii_digit())
        {
            return Err("Invalid update version".into());
        }
        out[i] = p.parse().map_err(|_| "Invalid update version")?;
    }
    Ok(out)
}

fn parse_manifest(bytes: &[u8]) -> Result<UpdateResult, String> {
    if bytes.len() > MAX_BYTES {
        return Err("Update response too large".into());
    }
    let manifest: Manifest =
        serde_json::from_slice(bytes).map_err(|_| "Invalid update response")?;
    let current = env!("CARGO_PKG_VERSION");
    let update_available = parse_version(&manifest.version)? > parse_version(current)?;
    Ok(UpdateResult {
        current_version: current.into(),
        latest_version: manifest.version,
        update_available,
        release_notes: manifest.release_notes,
    })
}

// WinHTTP provides Windows' certificate validation and avoids a new HTTP dependency.
// Redirects are disabled: only the fixed HTTPS host may supply a manifest.
type HInternet = *mut c_void;
#[link(name = "winhttp")]
extern "system" {
    fn WinHttpOpen(
        agent: *const u16,
        access: u32,
        proxy: *const u16,
        bypass: *const u16,
        flags: u32,
    ) -> HInternet;
    fn WinHttpConnect(session: HInternet, host: *const u16, port: u16, reserved: u32) -> HInternet;
    fn WinHttpOpenRequest(
        connect: HInternet,
        verb: *const u16,
        path: *const u16,
        version: *const u16,
        referer: *const u16,
        accept: *const *const u16,
        flags: u32,
    ) -> HInternet;
    fn WinHttpSetTimeouts(
        handle: HInternet,
        resolve: i32,
        connect: i32,
        send: i32,
        receive: i32,
    ) -> i32;
    fn WinHttpSetOption(handle: HInternet, option: u32, buffer: *const c_void, length: u32) -> i32;
    fn WinHttpSendRequest(
        handle: HInternet,
        headers: *const u16,
        headers_len: u32,
        optional: *const c_void,
        optional_len: u32,
        total_len: u32,
        context: usize,
    ) -> i32;
    fn WinHttpReceiveResponse(handle: HInternet, reserved: *mut c_void) -> i32;
    fn WinHttpQueryHeaders(
        handle: HInternet,
        level: u32,
        name: *const u16,
        buffer: *mut c_void,
        length: *mut u32,
        index: *mut u32,
    ) -> i32;
    fn WinHttpReadData(handle: HInternet, buffer: *mut c_void, size: u32, read: *mut u32) -> i32;
    fn WinHttpCloseHandle(handle: HInternet) -> i32;
}
struct Handle(HInternet);
impl Drop for Handle {
    fn drop(&mut self) {
        unsafe {
            WinHttpCloseHandle(self.0);
        }
    }
}
fn handle(value: HInternet) -> Result<Handle, String> {
    if value.is_null() {
        Err("Update check failed".into())
    } else {
        Ok(Handle(value))
    }
}
fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}
fn set_remaining(h: HInternet, started: Instant) -> Result<(), String> {
    let remaining = TIMEOUT
        .checked_sub(started.elapsed())
        .ok_or("Update check timed out")?;
    let ms = remaining.as_millis().max(1).min(i32::MAX as u128) as i32;
    if unsafe { WinHttpSetTimeouts(h, ms, ms, ms, ms) } == 0 {
        return Err("Update check failed".into());
    }
    Ok(())
}
fn fetch() -> Result<UpdateResult, String> {
    let start = Instant::now();
    unsafe {
        let session = handle(WinHttpOpen(
            wide("AbuUninstaller update check").as_ptr(),
            1,
            std::ptr::null(),
            std::ptr::null(),
            0,
        ))?;
        set_remaining(session.0, start)?;
        let connection = handle(WinHttpConnect(
            session.0,
            wide("uninstaller.abuc0de.com").as_ptr(),
            443,
            0,
        ))?;
        let request = handle(WinHttpOpenRequest(
            connection.0,
            wide("GET").as_ptr(),
            wide("/updates/latest.json").as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null(),
            0x00800000,
        ))?;
        let policy: u32 = 0; // WINHTTP_OPTION_REDIRECT_POLICY_NEVER
        if WinHttpSetOption(request.0, 88, &policy as *const _ as *const c_void, 4) == 0 {
            return Err("Update check failed".into());
        }
        set_remaining(request.0, start)?;
        if WinHttpSendRequest(request.0, std::ptr::null(), 0, std::ptr::null(), 0, 0, 0) == 0 {
            return Err("Update check failed".into());
        }
        set_remaining(request.0, start)?;
        if WinHttpReceiveResponse(request.0, std::ptr::null_mut()) == 0 {
            return Err("Update check failed".into());
        }
        let mut status = 0u32;
        let mut length = 4u32;
        if WinHttpQueryHeaders(
            request.0,
            19 | 0x20000000,
            std::ptr::null(),
            &mut status as *mut _ as *mut c_void,
            &mut length,
            std::ptr::null_mut(),
        ) == 0
            || status != 200
        {
            return Err("Update server returned an error".into());
        }
        let mut body = Vec::new();
        let mut buf = [0u8; 4096];
        loop {
            set_remaining(request.0, start)?;
            let mut n = 0;
            if WinHttpReadData(
                request.0,
                buf.as_mut_ptr() as *mut c_void,
                buf.len() as u32,
                &mut n,
            ) == 0
            {
                return Err("Update check failed".into());
            }
            if n == 0 {
                break;
            }
            if body.len() + n as usize > MAX_BYTES {
                return Err("Update response too large".into());
            }
            body.extend_from_slice(&buf[..n as usize]);
        }
        parse_manifest(&body)
    }
}

#[tauri::command]
pub async fn check_for_updates() -> Result<UpdateResult, String> {
    tauri::async_runtime::spawn_blocking(fetch)
        .await
        .map_err(|_| "Update check failed".to_string())?
}

#[tauri::command]
pub fn open_update_download() -> bool {
    let url = wide(DOWNLOAD_URL);
    unsafe {
        ShellExecuteW(
            None,
            w!("open"),
            PCWSTR(url.as_ptr()),
            None,
            None,
            SW_SHOWNORMAL,
        )
        .0 as isize
            > 32
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn versions_are_numeric_and_strict() {
        assert!(parse_version("2.10.0").unwrap() > parse_version("2.9.99").unwrap());
        for bad in [
            "1.2",
            "v1.2.3",
            "01.2.3",
            "1.2.3-beta",
            "1.2.3+foo",
            "1.2.-3",
            "18446744073709551616.0.0",
        ] {
            assert!(parse_version(bad).is_err(), "{bad}");
        }
    }
    #[test]
    fn manifest_validation_and_comparison() {
        let v = parse_manifest(br#"{"version":"999.0.0","release_notes":"hello"}"#).unwrap();
        assert!(v.update_available);
        assert_eq!(v.release_notes, "hello");
        let v =
            parse_manifest(format!("{{\"version\":\"{}\"}}", env!("CARGO_PKG_VERSION")).as_bytes())
                .unwrap();
        assert!(!v.update_available);
        assert_eq!(v.release_notes, "");
        assert!(parse_manifest(br#"{"version":"bad"}"#).is_err());
        assert!(parse_manifest(&vec![b' '; MAX_BYTES + 1]).is_err());
    }
}
