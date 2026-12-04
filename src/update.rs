//! Update checker + verified in-app self-updater over pinned HTTPS (`WinHTTP`).
//!
//! Security & reliability guarantees:
//! - Host is pinned to `uninstaller.abuc0de.com:443` with Windows TLS validation
//!   and redirects disabled; IPC never supplies an arbitrary URL.
//! - Downloaded binaries must pass PE (`MZ`) header validation, minimum size
//!   check, and SHA-256 verification when `sha256` is present in `latest.json`.
//! - Replaces the running executable atomically (`*.exe` -> `*.exe.old`, write
//!   new `*.exe`, update installed `DisplayVersion` if registered, relaunch)
//!   with UAC Setup fallback when running unelevated inside `Program Files`.

use serde::{Deserialize, Serialize};
use std::ffi::{c_void, OsStr};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use tauri::Emitter;
use windows::core::{w, PCWSTR};
use windows::Win32::UI::Shell::{ShellExecuteExW, ShellExecuteW, SHELLEXECUTEINFOW};
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

const MAX_MANIFEST_BYTES: usize = 64 * 1024;
const MAX_BINARY_BYTES: u64 = 32 * 1024 * 1024;
const MIN_BINARY_BYTES: u64 = 512 * 1024;
const CHECK_TIMEOUT: Duration = Duration::from_secs(10);
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(180);
const HOST: &str = "uninstaller.abuc0de.com";
const DOWNLOAD_URL: &str = "https://uninstaller.abuc0de.com/";

#[derive(Deserialize, Clone)]
struct Manifest {
    version: String,
    #[serde(default)]
    release_notes: String,
    #[serde(default)]
    sha256: String,
    #[serde(default)]
    asset: String,
}

#[derive(Serialize, Clone)]
pub struct UpdateResult {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub release_notes: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgress {
    /// downloading | verifying | installing | done
    pub phase: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub percent: u32,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInstallResult {
    pub ok: bool,
    pub version: String,
    pub method: String,
    pub message: String,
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

fn parse_manifest_full(bytes: &[u8]) -> Result<(Manifest, UpdateResult), String> {
    if bytes.len() > MAX_MANIFEST_BYTES {
        return Err("Update response too large".into());
    }
    let manifest: Manifest =
        serde_json::from_slice(bytes).map_err(|_| "Invalid update response")?;
    let current = env!("CARGO_PKG_VERSION");
    let update_available = parse_version(&manifest.version)? > parse_version(current)?;
    if !manifest.sha256.is_empty() {
        let s = manifest.sha256.trim();
        if s.len() != 64 || !s.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err("Invalid update checksum in manifest".into());
        }
    }
    let res = UpdateResult {
        current_version: current.into(),
        latest_version: manifest.version.clone(),
        update_available,
        release_notes: manifest.release_notes.clone(),
    };
    Ok((manifest, res))
}

#[cfg(test)]
fn parse_manifest(bytes: &[u8]) -> Result<UpdateResult, String> {
    parse_manifest_full(bytes).map(|(_, r)| r)
}

fn valid_asset_name(name: &str) -> Option<&str> {
    let s = name.trim();
    if s.starts_with("AbuUninstaller-")
        && s.ends_with(".exe")
        && s.len() <= 80
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
    {
        Some(s)
    } else {
        None
    }
}

// --------------------------------------------------------- pure-Rust SHA-256

struct Sha256 {
    state: [u32; 8],
    buf: [u8; 64],
    buf_len: usize,
    total_len: u64,
}

impl Sha256 {
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
        0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
        0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
        0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
        0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];

    fn new() -> Self {
        Self {
            state: [
                0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
                0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
            ],
            buf: [0u8; 64],
            buf_len: 0,
            total_len: 0,
        }
    }

    fn compress(state: &mut [u32; 8], block: &[u8; 64]) {
        let mut w = [0u32; 64];
        for (i, chunk) in block.chunks_exact(4).enumerate() {
            w[i] = u32::from_be_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }
        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut h] = *state;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = h
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(Self::K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);

            h = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }
        state[0] = state[0].wrapping_add(a);
        state[1] = state[1].wrapping_add(b);
        state[2] = state[2].wrapping_add(c);
        state[3] = state[3].wrapping_add(d);
        state[4] = state[4].wrapping_add(e);
        state[5] = state[5].wrapping_add(f);
        state[6] = state[6].wrapping_add(g);
        state[7] = state[7].wrapping_add(h);
    }

    fn update(&mut self, mut data: &[u8]) {
        self.total_len = self.total_len.wrapping_add(data.len() as u64);
        if self.buf_len > 0 {
            let take = (64 - self.buf_len).min(data.len());
            self.buf[self.buf_len..self.buf_len + take].copy_from_slice(&data[..take]);
            self.buf_len += take;
            data = &data[take..];
            if self.buf_len == 64 {
                Self::compress(&mut self.state, &self.buf);
                self.buf_len = 0;
            }
        }
        while data.len() >= 64 {
            let block: &[u8; 64] = data[..64].try_into().unwrap();
            Self::compress(&mut self.state, block);
            data = &data[64..];
        }
        if !data.is_empty() {
            self.buf[..data.len()].copy_from_slice(data);
            self.buf_len = data.len();
        }
    }

    fn finalize_hex(mut self) -> String {
        let bit_len = self.total_len.wrapping_mul(8);
        self.buf[self.buf_len] = 0x80;
        self.buf_len += 1;
        if self.buf_len > 56 {
            for b in &mut self.buf[self.buf_len..64] {
                *b = 0;
            }
            Self::compress(&mut self.state, &self.buf);
            self.buf_len = 0;
        }
        for b in &mut self.buf[self.buf_len..56] {
            *b = 0;
        }
        self.buf[56..64].copy_from_slice(&bit_len.to_be_bytes());
        Self::compress(&mut self.state, &self.buf);

        let mut hex = String::with_capacity(64);
        for word in self.state {
            hex.push_str(&format!("{word:08x}"));
        }
        hex
    }
}

// ------------------------------------------------------------------ WinHTTP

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

fn set_remaining(h: HInternet, started: Instant, budget: Duration) -> Result<(), String> {
    let remaining = budget
        .checked_sub(started.elapsed())
        .ok_or("Update request timed out")?;
    let ms = remaining.as_millis().max(1).min(30_000) as i32;
    if unsafe { WinHttpSetTimeouts(h, ms, ms, ms, ms) } == 0 {
        return Err("Update network error".into());
    }
    Ok(())
}

fn open_https_get(path: &str, started: Instant, budget: Duration) -> Result<(Handle, Handle, Handle, u32, u64), String> {
    unsafe {
        let session = handle(WinHttpOpen(
            wide("AbuUninstaller updater").as_ptr(),
            1,
            std::ptr::null(),
            std::ptr::null(),
            0,
        ))?;
        set_remaining(session.0, started, budget)?;
        let connection = handle(WinHttpConnect(
            session.0,
            wide(HOST).as_ptr(),
            443,
            0,
        ))?;
        let request = handle(WinHttpOpenRequest(
            connection.0,
            wide("GET").as_ptr(),
            wide(path).as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null(),
            0x00800000 | 0x00000100, // WINHTTP_FLAG_SECURE | WINHTTP_FLAG_REFRESH
        ))?;
        let policy: u32 = 0; // WINHTTP_OPTION_REDIRECT_POLICY_NEVER
        if WinHttpSetOption(request.0, 88, &policy as *const _ as *const c_void, 4) == 0 {
            return Err("Update request setup failed".into());
        }
        set_remaining(request.0, started, budget)?;
        if WinHttpSendRequest(request.0, std::ptr::null(), 0, std::ptr::null(), 0, 0, 0) == 0 {
            return Err("Could not reach update server".into());
        }
        set_remaining(request.0, started, budget)?;
        if WinHttpReceiveResponse(request.0, std::ptr::null_mut()) == 0 {
            return Err("No response from update server".into());
        }
        let mut status = 0u32;
        let mut len = 4u32;
        if WinHttpQueryHeaders(
            request.0,
            19 | 0x20000000, // WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER
            std::ptr::null(),
            &mut status as *mut _ as *mut c_void,
            &mut len,
            std::ptr::null_mut(),
        ) == 0
        {
            return Err("Update server header error".into());
        }

        // Query Content-Length as UTF-16 text so files > 4 GiB or missing headers never fail.
        let mut cl_buf = [0u16; 32];
        let mut cl_bytes = (cl_buf.len() * 2) as u32;
        let content_len = if WinHttpQueryHeaders(
            request.0,
            5, // WINHTTP_QUERY_CONTENT_LENGTH
            std::ptr::null(),
            cl_buf.as_mut_ptr() as *mut c_void,
            &mut cl_bytes,
            std::ptr::null_mut(),
        ) != 0
        {
            let chars = (cl_bytes as usize / 2).min(cl_buf.len());
            String::from_utf16_lossy(&cl_buf[..chars])
                .trim_matches('\0')
                .trim()
                .parse::<u64>()
                .unwrap_or(0)
        } else {
            0
        };

        Ok((session, connection, request, status, content_len))
    }
}

fn fetch_manifest() -> Result<(Manifest, UpdateResult), String> {
    let start = Instant::now();
    let (_s, _c, req, status, _) = open_https_get("/updates/latest.json", start, CHECK_TIMEOUT)?;
    if status != 200 {
        return Err("Update server returned an error".into());
    }
    let mut body = Vec::new();
    let mut buf = [0u8; 4096];
    unsafe {
        loop {
            set_remaining(req.0, start, CHECK_TIMEOUT)?;
            let mut n = 0;
            if WinHttpReadData(req.0, buf.as_mut_ptr() as *mut c_void, buf.len() as u32, &mut n) == 0 {
                return Err("Update check failed".into());
            }
            if n == 0 {
                break;
            }
            if body.len() + n as usize > MAX_MANIFEST_BYTES {
                return Err("Update response too large".into());
            }
            body.extend_from_slice(&buf[..n as usize]);
        }
    }
    parse_manifest_full(&body)
}

fn download_binary_to_temp(
    manifest: &Manifest,
    emit: &dyn Fn(UpdateProgress),
) -> Result<PathBuf, String> {
    let start = Instant::now();
    let mut candidates = Vec::new();
    if let Some(asset) = valid_asset_name(&manifest.asset) {
        candidates.push(format!("/download/{asset}"));
    }
    let versioned = format!("AbuUninstaller-Setup-{}.exe", manifest.version);
    if valid_asset_name(&versioned).is_some() {
        let p = format!("/download/{versioned}");
        if !candidates.contains(&p) {
            candidates.push(p);
        }
    }
    candidates.push("/download/AbuUninstaller-Portable.exe".to_string());

    let mut opened = None;
    for path in &candidates {
        let res = open_https_get(path, start, DOWNLOAD_TIMEOUT)?;
        if res.3 == 200 {
            opened = Some(res);
            break;
        }
    }
    let (_s, _c, req, _, total_bytes) =
        opened.ok_or_else(|| "Update binary not found on official server".to_string())?;
    if total_bytes > MAX_BINARY_BYTES {
        return Err("Update binary exceeds maximum allowed size".into());
    }

    let part_path = std::env::temp_dir().join(format!(
        "AbuUninstaller-Update-{}-{}.part",
        manifest.version,
        std::process::id()
    ));
    let mut file = std::fs::File::create(&part_path)
        .map_err(|e| format!("Cannot create temporary update file: {e}"))?;

    let mut hasher = Sha256::new();
    let mut downloaded = 0u64;
    let mut first_two = [0u8; 2];
    let mut buf = [0u8; 32 * 1024];
    let mut last_emit = Instant::now()
        .checked_sub(Duration::from_millis(200))
        .unwrap_or_else(Instant::now);

    emit(UpdateProgress {
        phase: "downloading".into(),
        downloaded_bytes: 0,
        total_bytes,
        percent: 0,
    });

    let read_res: Result<(), String> = (|| {
        unsafe {
            loop {
                set_remaining(req.0, start, DOWNLOAD_TIMEOUT)?;
                let mut n = 0u32;
                if WinHttpReadData(req.0, buf.as_mut_ptr() as *mut c_void, buf.len() as u32, &mut n) == 0 {
                    return Err("Network interrupted while downloading update".into());
                }
                if n == 0 {
                    break;
                }
                let chunk = &buf[..n as usize];
                if downloaded < 2 {
                    for (i, &b) in chunk.iter().take(2 - downloaded as usize).enumerate() {
                        first_two[downloaded as usize + i] = b;
                    }
                }
                downloaded = downloaded.saturating_add(n as u64);
                if downloaded > MAX_BINARY_BYTES {
                    return Err("Downloaded update exceeded size limit".into());
                }
                file.write_all(chunk)
                    .map_err(|e| format!("Disk write failed: {e}"))?;
                hasher.update(chunk);

                if last_emit.elapsed() >= Duration::from_millis(75) {
                    let pct = if total_bytes > 0 {
                        ((downloaded * 100) / total_bytes).min(99) as u32
                    } else {
                        50
                    };
                    emit(UpdateProgress {
                        phase: "downloading".into(),
                        downloaded_bytes: downloaded,
                        total_bytes,
                        percent: pct,
                    });
                    last_emit = Instant::now();
                }
            }
        }
        file.flush().map_err(|e| format!("Disk flush failed: {e}"))?;
        Ok(())
    })();

    drop(file);
    if let Err(e) = read_res {
        let _ = std::fs::remove_file(&part_path);
        return Err(e);
    }

    emit(UpdateProgress {
        phase: "verifying".into(),
        downloaded_bytes: downloaded,
        total_bytes: downloaded,
        percent: 100,
    });

    if downloaded < MIN_BINARY_BYTES || &first_two != b"MZ" {
        let _ = std::fs::remove_file(&part_path);
        return Err("Downloaded file is not a valid Windows executable".into());
    }

    let got_hash = hasher.finalize_hex();
    let expected = manifest.sha256.trim().to_ascii_lowercase();
    if !expected.is_empty() && got_hash != expected {
        let _ = std::fs::remove_file(&part_path);
        return Err("SHA-256 checksum mismatch — update aborted".into());
    }

    Ok(part_path)
}

fn update_installed_registry_version(new_version: &str, size_bytes: u64) {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_SET_VALUE};
    use winreg::RegKey;

    if let Some(scope) = crate::install::installed_scope() {
        let root = match scope {
            crate::install::Scope::Machine => RegKey::predef(HKEY_LOCAL_MACHINE),
            crate::install::Scope::User => RegKey::predef(HKEY_CURRENT_USER),
        };
        let key_path = crate::install::registry_key(scope);
        if let Ok(key) = root.open_subkey_with_flags(&key_path, KEY_SET_VALUE) {
            let _ = key.set_value("DisplayVersion", &new_version);
            let kb = (size_bytes / 1024) as u32;
            let _ = key.set_value("EstimatedSize", &kb);
        }
    }
}

fn launch_elevated_setup(setup_exe: &Path, args: &str) -> bool {
    let verb = crate::win::wide(OsStr::new("runas"));
    let file = crate::win::wide(setup_exe.as_os_str());
    let params = crate::win::wide(OsStr::new(args));
    unsafe {
        let mut info = SHELLEXECUTEINFOW {
            cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
            lpVerb: PCWSTR(verb.as_ptr()),
            lpFile: PCWSTR(file.as_ptr()),
            lpParameters: PCWSTR(params.as_ptr()),
            nShow: 1,
            ..Default::default()
        };
        ShellExecuteExW(&mut info).is_ok()
    }
}

/// Remove any leftover `*.exe.old` created during a previous in-place self-update.
pub fn cleanup_old_binary() {
    if let Ok(exe) = std::env::current_exe() {
        let old = exe.with_extension("exe.old");
        if old.exists() {
            let _ = std::fs::remove_file(&old);
        }
    }
}

fn perform_self_update(
    emit: &dyn Fn(UpdateProgress),
) -> Result<UpdateInstallResult, String> {
    let (manifest, info) = fetch_manifest()?;
    if !info.update_available {
        return Ok(UpdateInstallResult {
            ok: true,
            version: info.current_version,
            method: "none".into(),
            message: "Already running the latest version.".into(),
        });
    }

    let part_path = download_binary_to_temp(&manifest, emit)?;
    let size_bytes = std::fs::metadata(&part_path).map(|m| m.len()).unwrap_or(0);

    emit(UpdateProgress {
        phase: "installing".into(),
        downloaded_bytes: size_bytes,
        total_bytes: size_bytes,
        percent: 100,
    });

    let current_exe = std::env::current_exe()
        .map_err(|e| format!("Cannot locate running executable: {e}"))?;
    let old_exe = current_exe.with_extension("exe.old");
    let _ = std::fs::remove_file(&old_exe);

    // Path A: Direct atomic in-place swap (`current.exe` -> `current.exe.old`, copy new `current.exe`).
    if std::fs::rename(&current_exe, &old_exe).is_ok() {
        match std::fs::copy(&part_path, &current_exe) {
            Ok(_) => {
                let _ = std::fs::remove_file(&part_path);
                update_installed_registry_version(&manifest.version, size_bytes);
                let _ = std::process::Command::new(&current_exe).spawn();
                emit(UpdateProgress {
                    phase: "done".into(),
                    downloaded_bytes: size_bytes,
                    total_bytes: size_bytes,
                    percent: 100,
                });
                std::thread::spawn(|| {
                    std::thread::sleep(Duration::from_millis(400));
                    std::process::exit(0);
                });
                return Ok(UpdateInstallResult {
                    ok: true,
                    version: manifest.version,
                    method: "in_place".into(),
                    message: "Update installed — restarting into the new version…".into(),
                });
            }
            Err(copy_err) => {
                let _ = std::fs::rename(&old_exe, &current_exe);
                let _ = std::fs::remove_file(&part_path);
                return Err(format!("Could not write updated executable: {copy_err}"));
            }
        }
    }

    // Path B: Running unelevated from a protected folder (e.g. C:\Program Files).
    // Stage as AbuUninstaller-Setup-<ver>.exe and invoke elevated silent install + relaunch.
    let setup_path = std::env::temp_dir().join(format!(
        "AbuUninstaller-Setup-{}.exe",
        manifest.version
    ));
    let _ = std::fs::remove_file(&setup_path);
    std::fs::rename(&part_path, &setup_path)
        .or_else(|_| {
            std::fs::copy(&part_path, &setup_path).map(|_| {
                let _ = std::fs::remove_file(&part_path);
            })
        })
        .map_err(|e| format!("Cannot stage installer: {e}"))?;

    if launch_elevated_setup(&setup_path, "--install --silent --scope machine --relaunch") {
        emit(UpdateProgress {
            phase: "done".into(),
            downloaded_bytes: size_bytes,
            total_bytes: size_bytes,
            percent: 100,
        });
        std::thread::spawn(|| {
            std::thread::sleep(Duration::from_millis(400));
            std::process::exit(0);
        });
        Ok(UpdateInstallResult {
            ok: true,
            version: manifest.version,
            method: "elevated_setup".into(),
            message: "Installer launched — restarting into the new version…".into(),
        })
    } else {
        Err("Administrator approval was cancelled — update not installed".into())
    }
}

#[tauri::command]
pub async fn check_for_updates() -> Result<UpdateResult, String> {
    tauri::async_runtime::spawn_blocking(|| fetch_manifest().map(|(_, r)| r))
        .await
        .map_err(|_| "Update check failed".to_string())?
}

#[tauri::command]
pub async fn install_update(window: tauri::Window) -> Result<UpdateInstallResult, String> {
    crate::boot::log("install_update: starting");
    tauri::async_runtime::spawn_blocking(move || {
        let emit = |p: UpdateProgress| {
            let _ = window.emit("update:progress", p);
        };
        perform_self_update(&emit)
    })
    .await
    .map_err(|e| format!("Update task failed: {e}"))?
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
        assert!(parse_manifest(br#"{"version":"999.0.0","sha256":"badhash"}"#).is_err());
        assert!(parse_manifest(&vec![b' '; MAX_MANIFEST_BYTES + 1]).is_err());
    }

    #[test]
    fn sha256_matches_nist_vectors() {
        let mut h1 = Sha256::new();
        h1.update(b"");
        assert_eq!(
            h1.finalize_hex(),
            "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
        );

        let mut h2 = Sha256::new();
        h2.update(b"abc");
        assert_eq!(
            h2.finalize_hex(),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );

        let mut h3 = Sha256::new();
        h3.update(b"abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq");
        assert_eq!(
            h3.finalize_hex(),
            "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1"
        );
    }

    #[test]
    fn validates_asset_filenames_strictly() {
        assert_eq!(
            valid_asset_name("AbuUninstaller-Setup-2.2.0.exe"),
            Some("AbuUninstaller-Setup-2.2.0.exe")
        );
        assert!(valid_asset_name("../evil.exe").is_none());
        assert!(valid_asset_name("https://evil/x.exe").is_none());
        assert!(valid_asset_name("other.exe").is_none());
    }
}
