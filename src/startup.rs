//! Windows Startup Programs manager: reads and manages HKCU/HKLM Run keys
//! and Start Menu Startup folders, including Windows StartupApproved state.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use winreg::enums::*;
use winreg::{RegKey, RegValue};

const RUN_PATH: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Run";
const RUN_WOW_PATH: &str = r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Run";
const APPROVED_RUN: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
const APPROVED_RUN32: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run32";
const APPROVED_FOLDER: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\StartupFolder";

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct StartupEntry {
    pub id: String,
    pub name: String,
    pub command: String,
    /// "registry" or "folder"
    pub kind: String,
    /// "user" or "machine"
    pub scope: String,
    /// e.g. "HKCU\\SOFTWARE\\...\\Run" or folder path
    pub location: String,
    /// "HKCU", "HKLM", or "" for folder entries
    pub hive: String,
    /// Registry subkey path or full file path
    pub key_path: String,
    /// "x64", "x86", or ""
    pub arch: String,
    pub enabled: bool,
    pub target_path: Option<String>,
    pub exists: bool,
}

/// Extract the leading executable path from a Run command line so we can check
/// whether the target exists on disk and open its folder in Explorer.
pub fn extract_target_path(raw: &str) -> Option<String> {
    let s = raw.trim();
    if s.is_empty() {
        return None;
    }
    if let Some(rest) = s.strip_prefix('"') {
        if let Some(end) = rest.find('"') {
            let p = rest[..end].trim();
            return if p.is_empty() { None } else { Some(expand_env(p)) };
        }
    }
    let lower = s.to_lowercase();
    for ext in [".exe", ".bat", ".cmd", ".vbs", ".msc", ".lnk", ".ps1"] {
        if let Some(pos) = lower.find(ext) {
            let candidate = s[..pos + ext.len()].trim();
            if !candidate.is_empty() {
                return Some(expand_env(candidate));
            }
        }
    }
    s.split_whitespace().next().map(expand_env)
}

fn expand_env(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let chars: Vec<char> = input.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '%' {
            if let Some(rel_end) = chars[i + 1..].iter().position(|&c| c == '%') {
                let end = i + 1 + rel_end;
                let var: String = chars[i + 1..end].iter().collect();
                if !var.is_empty() {
                    if let Ok(val) = std::env::var(&var) {
                        out.push_str(&val);
                        i = end + 1;
                        continue;
                    }
                }
            }
        }
        out.push(chars[i]);
        i += 1;
    }
    out
}

/// Windows StartupApproved binary value: byte 0 is 0x02 or 0x06 when enabled,
/// 0x03 (or any odd byte) when disabled via Task Manager / Settings.
pub fn approved_bytes_enabled(bytes: &[u8]) -> bool {
    match bytes.first().copied() {
        Some(b) => (b & 1) == 0 && b != 0x03,
        None => true,
    }
}

fn approved_path_for(kind: &str, arch: &str) -> &'static str {
    if kind == "folder" {
        APPROVED_FOLDER
    } else if arch == "x86" {
        APPROVED_RUN32
    } else {
        APPROVED_RUN
    }
}

fn read_approved_enabled(root: &RegKey, approved_path: &str, value_name: &str) -> bool {
    let Ok(key) = root.open_subkey_with_flags(approved_path, KEY_READ | KEY_WOW64_64KEY) else {
        return true;
    };
    match key.get_raw_value(value_name) {
        Ok(val) => approved_bytes_enabled(&val.bytes),
        Err(_) => true,
    }
}

fn startup_folder(scope: &str) -> Option<PathBuf> {
    let base = if scope == "machine" {
        std::env::var_os("ProgramData")?
    } else {
        std::env::var_os("APPDATA")?
    };
    Some(
        PathBuf::from(base)
            .join("Microsoft")
            .join("Windows")
            .join("Start Menu")
            .join("Programs")
            .join("Startup"),
    )
}

/// Enumerate all Run registry values and Startup folder items.
pub fn list() -> Vec<StartupEntry> {
    let mut out: Vec<StartupEntry> = Vec::new();

    let reg_sources = [
        (HKEY_CURRENT_USER, "HKCU", "user", RUN_PATH, KEY_WOW64_64KEY, "x64"),
        (HKEY_LOCAL_MACHINE, "HKLM", "machine", RUN_PATH, KEY_WOW64_64KEY, "x64"),
        (HKEY_LOCAL_MACHINE, "HKLM", "machine", RUN_WOW_PATH, KEY_WOW64_64KEY, "x86"),
    ];

    for (hive_key, hive_label, scope, path, view, arch) in reg_sources {
        let root = RegKey::predef(hive_key);
        let Ok(key) = root.open_subkey_with_flags(path, KEY_READ | view) else {
            continue;
        };
        let approved_sub = approved_path_for("registry", arch);
        for item in key.enum_values().flatten() {
            let (name, val) = item;
            if name.trim().is_empty() {
                continue;
            }
            let command = reg_value_to_string(&val);
            let target_path = extract_target_path(&command);
            let exists = target_path
                .as_deref()
                .map(|p| Path::new(p).exists())
                .unwrap_or(false);
            let enabled = read_approved_enabled(&root, approved_sub, &name);
            let id = format!("reg-{}-{}-{}", hive_label, arch, name);
            out.push(StartupEntry {
                id,
                name,
                command,
                kind: "registry".to_string(),
                scope: scope.to_string(),
                location: format!("{}\\{}", hive_label, path),
                hive: hive_label.to_string(),
                key_path: path.to_string(),
                arch: arch.to_string(),
                enabled,
                target_path,
                exists,
            });
        }
    }

    for (hive_key, scope) in [(HKEY_CURRENT_USER, "user"), (HKEY_LOCAL_MACHINE, "machine")] {
        let Some(dir) = startup_folder(scope) else {
            continue;
        };
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        let root = RegKey::predef(hive_key);
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let fname = entry.file_name().to_string_lossy().to_string();
            if fname.eq_ignore_ascii_case("desktop.ini") {
                continue;
            }
            let enabled = read_approved_enabled(&root, APPROVED_FOLDER, &fname);
            let full = path.to_string_lossy().to_string();
            let id = format!("dir-{}-{}", scope, fname);
            out.push(StartupEntry {
                id,
                name: fname,
                command: full.clone(),
                kind: "folder".to_string(),
                scope: scope.to_string(),
                location: dir.to_string_lossy().to_string(),
                hive: if scope == "machine" { "HKLM".into() } else { "HKCU".into() },
                key_path: full.clone(),
                arch: String::new(),
                enabled,
                target_path: Some(full),
                exists: path.exists(),
            });
        }
    }

    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    out
}

fn reg_value_to_string(val: &RegValue) -> String {
    match val.vtype {
        REG_SZ | REG_EXPAND_SZ => {
            let u16s: Vec<u16> = val
                .bytes
                .chunks_exact(2)
                .map(|c| u16::from_le_bytes([c[0], c[1]]))
                .collect();
            let s = String::from_utf16_lossy(&u16s);
            s.trim_end_matches('\0').to_string()
        }
        _ => String::from_utf8_lossy(&val.bytes)
            .trim_end_matches('\0')
            .to_string(),
    }
}

/// Enable or disable a startup entry using Windows' native StartupApproved key.
pub fn set_enabled(
    kind: &str,
    scope: &str,
    arch: &str,
    name: &str,
    enabled: bool,
) -> Result<(), String> {
    if name.trim().is_empty() {
        return Err("invalid startup entry name".into());
    }
    let root = if scope == "machine" {
        RegKey::predef(HKEY_LOCAL_MACHINE)
    } else {
        RegKey::predef(HKEY_CURRENT_USER)
    };
    let approved_sub = approved_path_for(kind, arch);
    let (key, _) = root
        .create_subkey_with_flags(approved_sub, KEY_WRITE | KEY_WOW64_64KEY)
        .map_err(|e| format!("cannot update StartupApproved ({e})"))?;

    // Standard 12-byte StartupApproved binary format:
    // byte 0 = 0x02 (enabled) or 0x03 (disabled), remaining bytes = timestamp / zeros.
    let mut data = [0u8; 12];
    data[0] = if enabled { 0x02 } else { 0x03 };
    let val = RegValue {
        bytes: data.to_vec(),
        vtype: REG_BINARY,
    };
    key.set_raw_value(name, &val)
        .map_err(|e| format!("failed to write StartupApproved value: {e}"))?;
    Ok(())
}

/// Permanently remove a startup entry (Run registry value or Startup folder file).
pub fn remove(
    kind: &str,
    hive: &str,
    key_path: &str,
    arch: &str,
    name: &str,
) -> Result<(), String> {
    if kind == "folder" {
        let path = Path::new(key_path);
        if !path.exists() {
            return Ok(());
        }
        std::fs::remove_file(path).map_err(|e| format!("could not delete {}: {e}", path.display()))?;
        return Ok(());
    }

    let root = match hive {
        "HKLM" => RegKey::predef(HKEY_LOCAL_MACHINE),
        "HKCU" => RegKey::predef(HKEY_CURRENT_USER),
        _ => return Err("unsupported registry hive".into()),
    };
    let view = if key_path.to_lowercase().contains("wow6432node") || arch != "x86" {
        KEY_WOW64_64KEY
    } else {
        KEY_WOW64_32KEY
    };
    let key = root
        .open_subkey_with_flags(key_path, KEY_WRITE | view)
        .map_err(|e| format!("cannot open {hive}\\{key_path}: {e}"))?;
    match key.delete_value(name) {
        Ok(_) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("could not delete value {name}: {e}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_quoted_and_unquoted_command_targets() {
        assert_eq!(
            extract_target_path(r#""C:\Program Files\Demo App\demo.exe" --minimized"#),
            Some(r"C:\Program Files\Demo App\demo.exe".to_string())
        );
        assert_eq!(
            extract_target_path(r"C:\Tools\helper.exe /tray"),
            Some(r"C:\Tools\helper.exe".to_string())
        );
        assert_eq!(extract_target_path("   "), None);
    }

    #[test]
    fn decodes_startup_approved_enabled_flags() {
        assert!(approved_bytes_enabled(&[0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
        assert!(approved_bytes_enabled(&[0x06, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
        assert!(!approved_bytes_enabled(&[0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
        assert!(!approved_bytes_enabled(&[0x07, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
        assert!(approved_bytes_enabled(&[]));
    }
}
