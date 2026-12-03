//! Service discovery + removal through the registry index and sc.exe.

use std::process::Command;

use winreg::enums::{HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_64KEY};
use winreg::RegKey;

use crate::model::AppEntry;
use crate::win;

struct SvcInfo {
    name: String,
    display: String,
    image: String,
}

fn registry_services() -> Vec<SvcInfo> {
    let mut out = Vec::new();
    let root = RegKey::predef(HKEY_LOCAL_MACHINE);
    let key = match root.open_subkey_with_flags("SYSTEM\\CurrentControlSet\\Services", KEY_READ | KEY_WOW64_64KEY) {
        Ok(k) => k,
        Err(_) => return out,
    };
    for name in key.enum_keys().flatten() {
        let sub = match key.open_subkey_with_flags(&name, KEY_READ) {
            Ok(s) => s,
            Err(_) => continue,
        };
        let display = sub.get_value::<String, _>("DisplayName").unwrap_or_default();
        let image = sub.get_value::<String, _>("ImagePath").unwrap_or_default();
        if image.is_empty() {
            continue;
        }
        out.push(SvcInfo { name, display, image });
    }
    out
}

/// Services whose binary lives in the app's install tree, or whose name matches the app.
pub fn matching_services(app: &AppEntry) -> Vec<String> {
    let needles = crate::scanner::slug_candidates(app);
    let install = app
        .install_location
        .as_ref()
        .map(|s| s.to_lowercase())
        .unwrap_or_default();
    let mut hits = Vec::new();
    for svc in registry_services() {
        let image = svc.image.to_lowercase().replace('"', "");
        let display = svc.display.to_lowercase();
        let name = svc.name.to_lowercase();
        let by_path = install.len() > 6 && image.contains(&install);
        let by_name = needles.iter().any(|n| {
            let n = n.to_lowercase();
            n.len() > 4 && (display.contains(&n) || name.contains(&n))
        });
        if by_path || by_name {
            hits.push(svc.name);
        }
    }
    hits.sort();
    hits.dedup();
    hits
}

pub fn delete_service(name: &str) -> Result<(), String> {
    let mut cmd = Command::new("sc.exe");
    cmd.args(["delete", name]);
    win::hide_console(&mut cmd);
    match cmd.output() {
        Ok(out) => {
            let text = String::from_utf8_lossy(&out.stdout).to_lowercase();
            if out.status.success() && !text.contains("failed") {
                Ok(())
            } else {
                Err(text.trim().chars().take(160).collect())
            }
        }
        Err(e) => Err(e.to_string()),
    }
}

pub fn stop_service(name: &str) {
    let mut cmd = Command::new("sc.exe");
    cmd.args(["stop", name]);
    win::hide_console(&mut cmd);
    let _ = cmd.output();
}
