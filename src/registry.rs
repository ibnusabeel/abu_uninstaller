#![allow(dead_code)]

use std::path::PathBuf;

use winreg::enums::{
    HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY,
};
use winreg::{RegKey, RegValue};

use crate::model::AppEntry;

const UNINSTALL_PATHS: [&str; 3] = [
    "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
    "SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
    "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Installer\\UserData\\Products",
];

pub fn read_u32(key: &RegKey, name: &str) -> Option<u32> {
    key.get_value::<u32, _>(name).ok()
}

pub fn read_string(key: &RegKey, name: &str) -> Option<String> {
    key.get_value::<String, _>(name)
        .ok()
        .filter(|s| !s.trim().is_empty())
}

pub fn read_raw(key: &RegKey, name: &str) -> Option<RegValue> {
    key.get_raw_value(name).ok()
}

fn is_msi_source(uninstall: &str) -> bool {
    uninstall.to_lowercase().contains("msiexec")
}

fn normalize_date(raw: Option<String>) -> Option<String> {
    let s = raw?;
    if s.len() == 8 && s.chars().all(|c| c.is_ascii_digit()) {
        return Some(format!("{}-{}-{}", &s[0..4], &s[4..6], &s[6..8]));
    }
    Some(s)
}

/// Walk every uninstall hive/scope and return real applications.
pub fn enumerate() -> Vec<AppEntry> {
    let mut out: Vec<AppEntry> = Vec::new();
    let hives = [
        (HKEY_LOCAL_MACHINE, "HKLM", "machine"),
        (HKEY_CURRENT_USER, "HKCU", "user"),
    ];
    for (hive, hive_label, scope) in hives {
        for (view, arch) in [(KEY_WOW64_64KEY, "x64"), (KEY_WOW64_32KEY, "x86")] {
            let root = RegKey::predef(hive);
            for path in UNINSTALL_PATHS {
                let key = match root.open_subkey_with_flags(path, KEY_READ | view) {
                    Ok(k) => k,
                    Err(_) => continue,
                };
                for name in key.enum_keys().flatten() {
                    let sub = match key.open_subkey_with_flags(&name, KEY_READ | view) {
                        Ok(s) => s,
                        Err(_) => continue,
                    };
                    if let Some(entry) = read_entry(&sub, hive_label, &name, path, scope, arch) {
                        out.push(entry);
                    }
                }
            }
        }
    }
    // Prefer machine-wide x64 entries when the same product shows up twice.
    out.sort_by(|a, b| {
        let rank = |e: &AppEntry| (if e.scope == "machine" { 0 } else { 1 }, if e.arch == "x64" { 0 } else { 1 });
        rank(a).cmp(&rank(b))
    });

    // A product can be present in several uninstall paths (native + WOW6432Node,
    // or a stale key next to a live one). Collapse rows that describe the same
    // product, then guarantee every surviving id is unique for the UI.
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut unique: Vec<AppEntry> = Vec::with_capacity(out.len());
    for e in out {
        let key = format!(
            "{}|{}|{}|{}",
            e.name.to_lowercase().trim(),
            e.version.as_deref().unwrap_or("").to_lowercase(),
            e.publisher.as_deref().unwrap_or("").to_lowercase(),
            e.install_location.as_deref().unwrap_or("").to_lowercase(),
        );
        if !seen.insert(key) {
            continue;
        }
        unique.push(e);
    }
    let mut ids: std::collections::HashSet<String> = std::collections::HashSet::new();
    for (i, e) in unique.iter_mut().enumerate() {
        if !ids.insert(e.id.clone()) {
            e.id = format!("{}-{}", e.id, i);
            ids.insert(e.id.clone());
        }
    }

    unique.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    unique
}

fn read_entry(
    sub: &RegKey,
    hive: &str,
    key_name: &str,
    key_path: &str,
    scope: &str,
    arch: &str,
) -> Option<AppEntry> {
    let name = read_string(sub, "DisplayName")?;
    let uninstall = read_string(sub, "UninstallString");
    let quiet = read_string(sub, "QuietUninstallString");
    let system_component = read_u32(sub, "SystemComponent").unwrap_or(0) == 1;
    let no_remove = read_u32(sub, "NoRemove").unwrap_or(0) == 1;
    let release_type = read_string(sub, "ReleaseType").unwrap_or_default();
    let parent = read_u32(sub, "ParentKeyName").is_some() || read_u32(sub, "ParentDisplayName").is_some();

    if system_component || no_remove || !release_type.is_empty() || parent {
        return None;
    }
    if uninstall.is_none() && read_string(sub, "DisplayIcon").is_none() {
        return None;
    }

    let is_msi = uninstall.as_deref().map(is_msi_source).unwrap_or(false);
    let product_code = if is_msi {
        uninstall.as_deref().and_then(extract_product_code)
    } else {
        None
    };

    let id = format!("{}-{}-{}", hive, arch, key_name);
    let install_location = read_string(sub, "InstallLocation")
        .map(|s| s.trim_matches('"').trim_end_matches('\\').to_string())
        .filter(|s| !s.is_empty());

    Some(AppEntry {
        id,
        name,
        version: read_string(sub, "DisplayVersion"),
        publisher: read_string(sub, "Publisher"),
        install_location,
        uninstall_string: uninstall,
        quiet_uninstall_string: quiet,
        display_icon: read_string(sub, "DisplayIcon"),
        estimated_size_kb: read_u32(sub, "EstimatedSize").map(|v| v as u64),
        install_date: normalize_date(read_string(sub, "InstallDate")),
        hive: hive.to_string(),
        key_name: key_name.to_string(),
        key_path: format!("{}\\{}", key_path, key_name),
        scope: scope.to_string(),
        arch: arch.to_string(),
        system_component,
        is_msi,
        product_code,
    })
}

pub fn extract_product_code(raw: &str) -> Option<String> {
    let open = raw.find('{')?;
    let close = raw[open..].find('}')? + open;
    Some(raw[open..=close].to_string())
}

/// Remove an uninstall entry outright. Returns the deleted key path.
pub fn delete_entry(hive: &str, arch: &str, key_path: &str) -> Result<(), String> {
    let view = if arch == "x86" { KEY_WOW64_32KEY } else { KEY_WOW64_64KEY };
    delete_tree_native(hive, key_path, view)
}

/// Delete a key and everything under it.
///
/// This talks to advapi32 directly instead of going through winreg's
/// `delete_subkey`: RegDeleteKeyW needs DELETE access on the child key, and a
/// winreg handle opened with KEY_READ cannot supply it. That mismatch is why an
/// uninstall entry could survive a removal that reported success and the app came
/// back in Apps & Features. RegDeleteTreeW (the same call .NET uses) clears the
/// values and subkeys, then RegDeleteKeyW drops the key itself.
fn delete_tree_native(hive: &str, path: &str, view: u32) -> Result<(), String> {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{ERROR_FILE_NOT_FOUND, ERROR_SUCCESS, WIN32_ERROR};
    use windows::Win32::System::Registry::{
        RegCloseKey, RegDeleteKeyW, RegDeleteTreeW, RegOpenKeyExW, HKEY, HKEY_CURRENT_USER,
        HKEY_LOCAL_MACHINE, KEY_READ, KEY_WRITE, REG_SAM_FLAGS,
    };
    let root = match hive {
        "HKLM" => HKEY_LOCAL_MACHINE,
        _ => HKEY_CURRENT_USER,
    };
    let normalized = path.replace('/', "\\");
    let wp = wide_str(&normalized);
    let sub = PCWSTR(wp.as_ptr());
    // Two attempts before giving up:
    //  1. open the key and let RegDeleteTreeW wipe values + children, then drop it.
    //  2. plain RegDeleteTreeW/RegDeleteKeyW straight off the hive root, which
    //     needs only DELETE on the leaf and survives an ACL-locked container.
    // A machine with a security product that filters unsigned binaries can deny
    // both even though the key is deletable, so `reg.exe delete /f` is the last
    // resort: same token, signed tool, and it reports a real error code.
    let mut key = HKEY::default();
    let opened: WIN32_ERROR = unsafe {
        RegOpenKeyExW(
            root,
            sub,
            Some(0),
            KEY_READ | KEY_WRITE | REG_SAM_FLAGS(view),
            &mut key,
        )
    };
    if opened == ERROR_FILE_NOT_FOUND {
        return Ok(());
    }
    if opened == ERROR_SUCCESS {
        let _ = unsafe { RegDeleteTreeW(key, PCWSTR::null()) };
        unsafe {
            let _ = RegCloseKey(key);
        }
        let dropped = unsafe { RegDeleteKeyW(root, sub) };
        if dropped == ERROR_SUCCESS || dropped == ERROR_FILE_NOT_FOUND {
            return Ok(());
        }
    }
    let wiped = unsafe { RegDeleteTreeW(root, sub) };
    let dropped = unsafe { RegDeleteKeyW(root, sub) };
    if dropped == ERROR_SUCCESS || dropped == ERROR_FILE_NOT_FOUND {
        return Ok(());
    }
    let hive_name = if hive.eq_ignore_ascii_case("HKLM") { "HKLM" } else { "HKCU" };
    let full = format!("{hive_name}\\{normalized}");
    let mut cmd = std::process::Command::new("reg.exe");
    cmd.args(["delete", &full, "/f"]);
    crate::win::hide_console(&mut cmd);
    match cmd.output() {
        Ok(out) if out.status.success() => Ok(()),
        Ok(out) => {
            let text = String::from_utf8_lossy(&out.stderr).trim().to_string();
            let denied = [opened, wiped, dropped].iter().any(|c| c.0 == 5)
                || text.to_lowercase().contains("access is denied");
            let hint = if denied {
                " - every method (native, tree, reg.exe) was refused: retry as administrator, or let security software allow this app"
            } else {
                ""
            };
            Err(format!(
                "open 0x{:08X}, wipe 0x{:08X}, drop 0x{:08X}, reg.exe: {}{}",
                opened.0,
                wiped.0,
                dropped.0,
                if text.is_empty() { "failed".to_string() } else { text },
                hint
            ))
        }
        Err(e) => Err(format!("could not run reg.exe: {e}")),
    }
}
fn wide_str(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

/// Everything an installer leaves behind that the vendor forgot to clean up.
pub fn orphan_keys(match_name: &str, match_publisher: &str) -> Vec<(String, String, String)> {
    let mut hits = Vec::new();
    let needle = match_name.to_lowercase();
    let pub_needle = match_publisher.to_lowercase();
    if needle.len() < 3 {
        return hits;
    }
    // HKCU\\Software is NOT redirected by WOW64 (only \\Classes is), so the 32-bit view
    // returns the very same keys and the real 32-bit subtree under WOW6432Node stays invisible.
    // Enumerate that physical subtree explicitly or its keys survive every removal.
    let mut combos: Vec<(u32, &str, &str)> = Vec::new();
    for base in ["SOFTWARE", "SOFTWARE\\Classes\\Applications"] {
        combos.push((KEY_WOW64_64KEY, "x64", base));
        combos.push((KEY_WOW64_32KEY, "x86", base));
    }
    for base in ["SOFTWARE\\WOW6432Node", "SOFTWARE\\WOW6432Node\\Classes\\Applications"] {
        combos.push((KEY_WOW64_64KEY, "x86", base));
    }
    for (hive, label) in [(HKEY_CURRENT_USER, "HKCU"), (HKEY_LOCAL_MACHINE, "HKLM")] {
        for (view, arch, base) in combos.iter().copied() {
            {
                let root = RegKey::predef(hive);
                let key = match root.open_subkey_with_flags(base, KEY_READ | view) {
                    Ok(k) => k,
                    Err(_) => continue,
                };
                for name in key.enum_keys().flatten() {
                    let lower = name.to_lowercase();
                    let name_hit = needle.contains(&lower) || lower.contains(&needle);
                    let pub_hit = !pub_needle.is_empty() && pub_needle.len() > 3 && lower == pub_needle;
                    if name_hit || pub_hit {
                        hits.push((
                            label.to_string(),
                            arch.to_string(),
                            format!("{}{}{}", base, '\\', name),
                        ));
                    }
                }
            }
        }
    }
    hits.sort();
    hits.dedup();
    hits
}

fn view_for(arch: &str) -> u32 {
    if arch == "x86" {
        KEY_WOW64_32KEY
    } else {
        KEY_WOW64_64KEY
    }
}

pub fn key_exists(hive: &str, path: &str) -> bool {
    key_exists_in(hive, path, "x64") || key_exists_in(hive, path, "x86")
}

pub fn key_exists_in(hive: &str, path: &str, arch: &str) -> bool {
    let root = match hive {
        "HKLM" => RegKey::predef(HKEY_LOCAL_MACHINE),
        _ => RegKey::predef(HKEY_CURRENT_USER),
    };
    root.open_subkey_with_flags(path, KEY_READ | view_for(arch)).is_ok()
}

/// Delete a key subtree inside one registry view.
///
/// The view matters: the same key name can be visible through both the 64-bit
/// and 32-bit views (registry reflection), and enumerating one view then
/// opening the other is what produces `The system cannot find the file
/// specified. (os error 2)` on a key that plainly exists.
pub fn delete_raw_key(hive: &str, path: &str, arch: &str) -> Result<(), String> {
    // Paths arrive either as `SOFTWARE\Vendor\App` or with the legacy
    // forward slashes; normalise both before splitting off the leaf key.
    let normalized = path.replace('/', "\\");
    // A path that literally contains WOW6432Node is a physical location, not a view:
    // opening it through the 32-bit view would double the segment and miss the key.
    let view = if normalized.to_lowercase().contains("wow6432node") {
        KEY_WOW64_64KEY
    } else {
        view_for(arch)
    };
    delete_tree_native(hive, &normalized, view)
}

pub fn install_root_of(path: &PathBuf) -> Option<PathBuf> {
    Some(path.clone())
}

/// Pull the executable path out of an UninstallString.
fn first_exe_path(raw: &str) -> Option<String> {
    let s = raw.trim();
    if s.to_lowercase().contains("msiexec") {
        return None;
    }
    if let Some(stripped) = s.strip_prefix('"') {
        if let Some(end) = stripped.find('"') {
            return Some(stripped[..end].to_string());
        }
    }
    let lower = s.to_lowercase();
    if let Some(pos) = lower.find(".exe") {
        return Some(s[..pos + 4].to_string());
    }
    None
}

/// Uninstall entries whose program no longer exists on disk: the ghost rows
/// that pile up in Apps & Features and that no vendor uninstaller will ever
/// clean, because there is no program left to run.
pub fn ghosts() -> Vec<crate::model::GhostEntry> {
    let mut out = Vec::new();
    for e in enumerate() {
        let mut reason: Option<String> = None;
        if let Some(loc) = &e.install_location {
            if !std::path::Path::new(loc).exists() {
                reason = Some(format!("install folder is gone: {}", loc));
            }
        }
        if reason.is_none() {
            let raw = e.uninstall_string.as_ref().or(e.quiet_uninstall_string.as_ref());
            if let Some(raw) = raw {
                if let Some(exe) = first_exe_path(raw) {
                    if !std::path::Path::new(&exe).exists() {
                        reason = Some(format!("uninstaller is gone: {}", exe));
                    }
                }
            }
        }
        if let Some(reason) = reason {
            out.push(crate::model::GhostEntry {
                id: e.id.clone(),
                name: e.name.clone(),
                hive: e.hive.clone(),
                arch: e.arch.clone(),
                key_path: e.key_path.clone(),
                reason,
                install_location: e.install_location.clone(),
            });
        }
    }
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    out
}