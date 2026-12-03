//! Service management for the Services and Utility tabs: enumerate every
//! service, start/stop it, change its startup type, and run the curated
//! "strip this image down" presets (update, defender, telemetry, ghost prep).
//!
//! Everything goes through sc.exe. The registry supplies the parts one sc call
//! cannot: display names as real UTF-16, and the Start value that separates
//! automatic-delayed from plain automatic.

use std::collections::HashMap;
use std::process::Command;

use serde::Serialize;
use winreg::enums::{HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_64KEY};
use winreg::RegKey;

use crate::win;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ServiceInfo {
    pub name: String,
    pub display: String,
    /// running | stopped | paused | start_pending | stop_pending | unknown
    pub status: String,
    /// boot | system | auto | delayed | manual | disabled | unknown
    pub start: String,
    pub image: String,
    pub desc: String,
}

fn run_sc(args: &[&str]) -> Result<String, String> {
    let mut cmd = Command::new("sc.exe");
    cmd.args(args);
    win::hide_console(&mut cmd);
    let out = cmd.output().map_err(|e| e.to_string())?;
    let mut text = String::from_utf8_lossy(&out.stdout).to_string();
    text.push_str(&String::from_utf8_lossy(&out.stderr));
    check_sc_result(out.status.success(), &out.status.to_string(), text)
}

fn check_sc_result(success: bool, status: &str, text: String) -> Result<String, String> {
    if !success {
        let detail = failure_line(&text);
        return Err(format!("sc.exe exited with {status}{}", if detail.is_empty() { String::new() } else { format!(": {detail}") }));
    }
    Ok(text)
}

/// sc.exe reports failures as "[SC] OpenService FAILED 5: Access is denied."
/// Keep the failed line, drop the banner.
fn failure_line(text: &str) -> String {
    let t = text.trim();
    let line = t
        .lines()
        .find(|l| l.to_lowercase().contains("failed"))
        .unwrap_or(t);
    line.trim().chars().take(200).collect()
}

fn sc_ok(args: &[&str], done: &str) -> Result<String, String> {
    run_sc(args)?;
    Ok(done.to_string())
}

/// Parse service names and numeric SCM states; never infer state from translated text.
fn parse_states(text: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let mut current = String::new();
    for line in text.lines() {
        let t = line.trim();
        if let Some(rest) = t.strip_prefix("SERVICE_NAME:") {
            current = rest.trim().to_lowercase();
        } else if t.starts_with("STATE") && !current.is_empty() {
            let state = match service_state(t) {
                Some(1) => "stopped", Some(2) => "start_pending", Some(3) => "stop_pending",
                Some(4) => "running", Some(5) => "continue_pending", Some(6) => "pause_pending",
                Some(7) => "paused", _ => "unknown",
            };
            map.insert(current.clone(), state.to_string());
            current.clear();
        }
    }
    map
}

fn live_states() -> Result<HashMap<String, String>, String> {
    // SCM enumeration supports up to 256 KiB; surface truncation rather than claiming
    // that a partial listing is complete.
    let text = run_sc(&["query", "type=", "service", "state=", "all", "bufsize=", "262144"])?;
    if text.to_ascii_lowercase().contains("more data") || text.contains("Enum: more") {
        return Err("service enumeration exceeded the SCM buffer; listing may be incomplete".into());
    }
    Ok(parse_states(&text))
}

fn is_service_type(value: u32) -> bool {
    value & (0x10 | 0x20 | 0x40 | 0x80) != 0
}

fn start_label(raw: u32, delayed: bool) -> &'static str {
    match raw {
        0 => "boot",
        1 => "system",
        2 => {
            if delayed {
                "delayed"
            } else {
                "auto"
            }
        }
        3 => "manual",
        4 => "disabled",
        _ => "unknown",
    }
}

fn clean_display(value: String, fallback: &str) -> String {
    // Localised installs store "@%SystemRoot%\system32\shell32.dll,-1234"
    // indirection instead of a literal name; the service name reads better.
    if value.is_empty() || value.starts_with('@') {
        fallback.to_string()
    } else {
        value
    }
}

pub fn list() -> Result<Vec<ServiceInfo>, String> {
    let states = live_states()?;
    let mut out = Vec::new();
    let root = RegKey::predef(HKEY_LOCAL_MACHINE);
    let key = root.open_subkey_with_flags("SYSTEM\\CurrentControlSet\\Services", KEY_READ | KEY_WOW64_64KEY)
        .map_err(|e| format!("cannot open services registry: {e}"))?;
    for name in key.enum_keys() {
        let name = name.map_err(|e| format!("cannot enumerate services registry: {e}"))?;
        let sub = key.open_subkey_with_flags(&name, KEY_READ)
            .map_err(|e| format!("cannot open service registry key {name}: {e}"))?;
        // Missing Type occurs for non-service registry entries. ImagePath is not a
        // reliable discriminator: drivers have one and services may lack one.
        let service_type = match sub.get_value::<u32, _>("Type") {
            Ok(value) => value,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(e) => return Err(format!("cannot read service type for {name}: {e}")),
        };
        if !is_service_type(service_type) { continue; }
        let image = sub.get_value::<String, _>("ImagePath").unwrap_or_default();
        let start_raw = sub.get_value::<u32, _>("Start").unwrap_or(u32::MAX);
        let delayed = sub.get_value::<u32, _>("DelayedAutostart").unwrap_or(0) == 1;
        let display = clean_display(sub.get_value::<String, _>("DisplayName").unwrap_or_default(), &name);
        let desc_raw = sub.get_value::<String, _>("Description").unwrap_or_default();
        let desc = if desc_raw.starts_with('@') {
            String::new()
        } else {
            desc_raw.chars().take(240).collect()
        };
        let key_name = name.to_lowercase();
        out.push(ServiceInfo {
            status: states.get(&key_name).cloned().unwrap_or_else(|| "unknown".into()),
            start: start_label(start_raw, delayed).to_string(),
            display,
            image,
            desc,
            name,
        });
    }
    out.sort_by(|a, b| a.display.to_lowercase().cmp(&b.display.to_lowercase()));
    Ok(out)
}

// Protect known critical services at the backend boundary, including preset calls.
fn validate_action(name: &str, action: &str) -> Result<String, String> {
    if name.is_empty() || name.trim() != name || name.chars().any(|c| c.is_control() || c == '/' || c == '\\') {
        return Err("invalid service name".into());
    }
    let action = action.to_ascii_lowercase();
    let action = if action == "disable" { "disabled" } else { &action };
    if !matches!(action, "start" | "stop" | "restart" | "auto" | "delayed" | "manual" | "disabled") {
        return Err(format!("unknown action: {action}"));
    }
    const CRITICAL: &[&str] = &["rpcss", "dcomlaunch", "winmgmt", "eventlog", "gpsvc", "plugplay", "power", "profsvc", "schedule", "usermanager", "samss", "lsm", "winlogon", "brokerinfrastructure", "cryptsvc", "trustedinstaller", "securityhealthservice", "coremessagingregisternotification", "wudfsvc"];
    if CRITICAL.iter().any(|s| name.eq_ignore_ascii_case(s)) && matches!(action, "stop" | "restart" | "disabled" | "manual") {
        return Err(format!("refusing {action} on critical service {name}"));
    }
    Ok(action.to_string())
}

/// Changes startup configuration only; disabling does not stop a running service.
pub fn set_action(name: &str, action: &str) -> Result<String, String> {
    let action = validate_action(name, action)?;
    match action.as_str() {
        "start" => sc_ok(&["start", name], "start request accepted; check status"),
        "stop" => sc_ok(&["stop", name], "stop request accepted; check status"),
        "restart" => {
            sc_ok(&["stop", name], "stop request accepted")?;
            // sc stop is asynchronous: wait for an actual stopped state before starting.
            for _ in 0..30 {
                let text = run_sc(&["query", name])?;
                if service_state(&text) == Some(1) {
                    return sc_ok(&["start", name], "start request accepted; check status");
                }
                std::thread::sleep(std::time::Duration::from_secs(1));
            }
            Err("stop request accepted, but service did not reach stopped state within 30 seconds; not started".into())
        }
        "auto" => sc_ok(&["config", name, "start=", "auto"], "startup: automatic"),
        "delayed" => sc_ok(&["config", name, "start=", "delayed-auto"], "startup: automatic (delayed)"),
        "manual" => sc_ok(&["config", name, "start=", "demand"], "startup: manual"),
        "disabled" => sc_ok(&["config", name, "start=", "disabled"], "startup: disabled; running service was not stopped"),
        _ => unreachable!(),
    }
}

fn service_state(text: &str) -> Option<u32> {
    text.lines().map(str::trim).find(|line| line.starts_with("STATE"))?
        .split_once(':')?.1.split_whitespace().next()?.parse().ok()
}

// ------------------------------------------------------------------ presets

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PresetItem {
    pub name: &'static str,
    pub label: &'static str,
    pub why: &'static str,
    /// disable | manual | auto | delayed
    pub action: &'static str,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Preset {
    pub id: &'static str,
    pub title: &'static str,
    pub blurb: &'static str,
    /// low | medium | high
    pub risk: &'static str,
    pub note: &'static str,
    pub items: Vec<PresetItem>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ItemResult {
    pub name: String,
    pub label: String,
    pub action: String,
    pub ok: bool,
    pub message: String,
}

fn it(name: &'static str, label: &'static str, why: &'static str, action: &'static str) -> PresetItem {
    PresetItem { name, label, why, action }
}

pub fn presets() -> Vec<Preset> {
    vec![
        Preset {
            id: "update",
            title: "WINDOWS UPDATE",
            blurb: "Changes startup types for update services; running services are not stopped. Windows may reject changes.",
            risk: "medium",
            note: "A frozen image will stop receiving security patches. Re-enable before handing the machine to an end user.",
            items: vec![
                it("wuauserv", "Windows Update", "downloads and installs patches", "disable"),
                it("UsoSvc", "Update Orchestrator", "schedules update scans", "disable"),
                it("WaaSMedicSvc", "Update Medic", "repairs update components; may refuse to stop", "disable"),
                it("DoSvc", "Delivery Optimization", "peer-to-peer patch sharing", "disable"),
                it("bits", "Background Transfer", "queues update downloads", "manual"),
            ],
        },
        Preset {
            id: "defender",
            title: "WINDOWS DEFENDER",
            blurb: "Real-time scanning, network inspection and the EDR sensor.",
            risk: "high",
            note: "Windows may protect these services and reject changes. This tool does not bypass protections; disabling security services can leave the machine unprotected.",
            items: vec![
                it("WinDefend", "Defender Antivirus", "real-time file scanning", "disable"),
                it("WdNisSvc", "Network Inspection", "network attack detection", "disable"),
                it("Sense", "Defender for Endpoint", "EDR sensor", "disable"),
            ],
        },
        Preset {
            id: "telemetry",
            title: "TELEMETRY & REPORTING",
            blurb: "Diagnostic upload, error reporting, compatibility prompts and the WAP push channel.",
            risk: "low",
            note: "Disabling these services can affect diagnostics, device management and support.",
            items: vec![
                it("DiagTrack", "Connected User Experiences", "sends diagnostic data to Microsoft", "disable"),
                it("dmwappushservice", "Device Management WAP", "telemetry push channel", "disable"),
                it("WerSvc", "Error Reporting", "uploads crash dumps", "disable"),
                it("PcaSvc", "Compatibility Assistant", "watches programs for compatibility fixes", "manual"),
                it("DPS", "Diagnostic Policy", "collects diagnostics for support", "manual"),
            ],
        },
        Preset {
            id: "perf",
            title: "SPEED & MEMORY",
            blurb: "Indexer, prefetcher and background media sharing - the usual suspects on a 4 GB ghost image.",
            risk: "medium",
            note: "No search index means Start-menu and Explorer search get slow. Print Spooler off means no printing.",
            items: vec![
                it("SysMain", "Superfetch", "preloads programs into RAM", "disable"),
                it("WSearch", "Windows Search", "indexes files and mail", "disable"),
                it("Spooler", "Print Spooler", "spools print jobs", "disable"),
                it("WMPNetworkSvc", "Media Player Sharing", "shares media over the network", "disable"),
                it("Fax", "Fax", "fax modem support", "disable"),
            ],
        },
        Preset {
            id: "xbox",
            title: "XBOX & GAME BAR",
            blurb: "Live auth, cloud saves, networking and accessory services.",
            risk: "low",
            note: "Set to manual rather than disabled so the Xbox app can still start them on demand.",
            items: vec![
                it("XblAuthManager", "Xbox Live Auth", "sign-in for Xbox Live", "manual"),
                it("XblGameSave", "Xbox Live Save", "cloud save sync", "manual"),
                it("XboxNetApiSvc", "Xbox Live Networking", "multiplayer networking", "manual"),
                it("XboxGipSvc", "Xbox Accessories", "controller pairing", "manual"),
            ],
        },
        Preset {
            id: "remote",
            title: "REMOTE ACCESS",
            blurb: "Remote registry, UPnP discovery and WinRM - exposure nobody needs on a clone.",
            risk: "low",
            note: "Breaks remote registry editing and UPnP port mapping. Local admin tools are unaffected.",
            items: vec![
                it("RemoteRegistry", "Remote Registry", "lets remote users edit this registry", "disable"),
                it("SSDPSRV", "SSDP Discovery", "UPnP device discovery", "manual"),
                it("upnphost", "UPnP Host", "UPnP device hosting", "manual"),
                it("WinRM", "Windows Remote Management", "remote PowerShell endpoint", "manual"),
            ],
        },
        Preset {
            id: "ghost",
            title: "GHOST PREP",
            blurb: "Changes multiple services at once: update, telemetry, search, prefetch, Xbox and remote access. Leaves Defender alone.",
            risk: "high",
            note: "Made for sysprep / imaging: fewer background services, smaller first-boot footprint. This preset does not change Defender; it does not verify Defender status.",
            items: vec![
                it("wuauserv", "Windows Update", "patch pipeline", "disable"),
                it("UsoSvc", "Update Orchestrator", "update scans", "disable"),
                it("WaaSMedicSvc", "Update Medic", "update repair", "disable"),
                it("DoSvc", "Delivery Optimization", "patch peer sharing", "disable"),
                it("DiagTrack", "Connected User Experiences", "diagnostic upload", "disable"),
                it("dmwappushservice", "Device Management WAP", "telemetry push", "disable"),
                it("WerSvc", "Error Reporting", "crash uploads", "disable"),
                it("SysMain", "Superfetch", "prefetch into RAM", "disable"),
                it("WSearch", "Windows Search", "file indexer", "disable"),
                it("RemoteRegistry", "Remote Registry", "remote registry access", "disable"),
                it("XblAuthManager", "Xbox Live Auth", "Xbox sign-in", "manual"),
                it("XblGameSave", "Xbox Live Save", "cloud saves", "manual"),
                it("XboxNetApiSvc", "Xbox Networking", "multiplayer", "manual"),
                it("XboxGipSvc", "Xbox Accessories", "controllers", "manual"),
                it("SSDPSRV", "SSDP Discovery", "UPnP discovery", "manual"),
                it("upnphost", "UPnP Host", "UPnP hosting", "manual"),
            ],
        },
    ]
}

/// Runs a preset in order, reporting each item as it lands.
pub fn apply(preset_id: &str, dry_run: bool, on_item: &mut dyn FnMut(&ItemResult)) -> Result<Vec<ItemResult>, String> {
    let preset = match presets().into_iter().find(|p| p.id == preset_id) {
        Some(p) => p,
        None => return Err(format!("unknown preset: {preset_id}")),
    };
    let mut out = Vec::with_capacity(preset.items.len());
    for item in preset.items {
        let validation = validate_action(item.name, item.action);
        let result = if dry_run && validation.is_err() {
            ItemResult { name: item.name.into(), label: item.label.into(), action: item.action.into(), ok: false, message: validation.unwrap_err() }
        } else if dry_run {
            ItemResult {
                name: item.name.to_string(),
                label: item.label.to_string(),
                action: item.action.to_string(),
                ok: true,
                message: format!("dry run: would set {}", item.action),
            }
        } else {
            let (ok, message) = match set_action(item.name, item.action) {
                Ok(m) => (true, m),
                Err(e) => (false, e),
            };
            ItemResult {
                name: item.name.to_string(),
                label: item.label.to_string(),
                action: item.action.to_string(),
                ok,
                message,
            }
        };
        on_item(&result);
        out.push(result);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_preset_id_is_unique_and_items_named() {
        let all = presets();
        let mut ids: Vec<&str> = all.iter().map(|p| p.id).collect();
        ids.sort();
        ids.dedup();
        assert_eq!(ids.len(), all.len(), "preset ids must be unique");
        for p in &all {
            assert!(!p.items.is_empty(), "{} has no items", p.id);
            for i in &p.items {
                assert!(!i.name.is_empty(), "{} has an unnamed item", p.id);
                assert!(
                    matches!(i.action, "disable" | "disabled" | "manual" | "auto" | "delayed"),
                    "{}:{} bad action {}", p.id, i.name, i.action
                );
            }
        }
    }

    #[test]
    fn critical_actions_and_alias_are_guarded() {
        for action in ["disable", "disabled", "stop", "restart", "manual"] {
            assert!(validate_action("RpcSs", action).is_err());
        }
        assert_eq!(validate_action("Spooler", "disable").unwrap(), "disabled");
        assert!(validate_action(" Spooler", "stop").is_err());
        assert!(validate_action("Spooler", "invalid").is_err());
    }

    #[test]
    fn no_invented_restore_and_unknown_preset_errors() {
        assert!(!presets().iter().any(|p| p.id == "restore"));
        assert!(apply("restore", true, &mut |_| {}).is_err());
        for p in presets() {
            let result = apply(p.id, true, &mut |_| {}).unwrap();
            assert!(result.iter().all(|i| i.ok));
        }
    }

    #[test]
    fn sc_exit_failure_is_reported_even_without_english_failure_text() {
        assert!(check_sc_result(false, "exit code: 5", "Zugriff verweigert".into()).unwrap_err().contains("exit code: 5"));
        assert!(check_sc_result(false, "exit code: 1", String::new()).is_err());
        assert!(check_sc_result(true, "exit code: 0", "ok".into()).is_ok());
    }

    #[test]
    fn enumerate_service_types_and_states() {
        for value in [0x10, 0x20, 0x50, 0xd0, 0x120] { assert!(is_service_type(value)); }
        for value in [0, 1, 2, 8, 0x100] { assert!(!is_service_type(value)); }
        let parsed = parse_states("SERVICE_NAME: RpcSs\n STATE : 4 RUNNING\nSERVICE_NAME: Foo\n STATE : 3 whatever\nSERVICE_NAME: Bar\n STATE : 7 PAUSED\n");
        assert_eq!(parsed.get("rpcss").map(String::as_str), Some("running"));
        assert_eq!(parsed.get("foo").map(String::as_str), Some("stop_pending"));
        assert_eq!(parsed.get("bar").map(String::as_str), Some("paused"));
    }

    #[test]
    fn parse_service_state_numerically() {
        assert_eq!(service_state("        STATE              : 1  STOPPED"), Some(1));
        assert_eq!(service_state("        STATE              : 3  STOP_PENDING"), Some(3));
        assert_eq!(service_state("invalid"), None);
    }

    #[test]
    fn start_label_maps_registry_values() {
        assert_eq!(start_label(0, false), "boot");
        assert_eq!(start_label(2, false), "auto");
        assert_eq!(start_label(2, true), "delayed");
        assert_eq!(start_label(3, false), "manual");
        assert_eq!(start_label(4, false), "disabled");
        assert_eq!(start_label(9, false), "unknown");
    }

    #[test]
    fn indirection_display_names_fall_back_to_the_service_name() {
        assert_eq!(clean_display("@%SystemRoot%\\system32\\x.dll,-1".into(), "wuauserv"), "wuauserv");
        assert_eq!(clean_display(String::new(), "spooler"), "spooler");
        assert_eq!(clean_display("Print Spooler".into(), "spooler"), "Print Spooler");
    }
}
