//! Microsoft Store / UWP Appx bloatware scanner and remover.
//!
//! Protects critical system frameworks and Store runtime packages so removing
//! preinstalled bloatware never breaks Windows Shell, Store or Winget.

use std::process::Command;

use serde::{Deserialize, Serialize};

use crate::win;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AppxEntry {
    pub name: String,
    pub full_name: String,
    pub version: String,
    pub publisher: String,
    pub label: String,
    pub desc: String,
    pub bloat: bool,
    pub microsoft: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AppxRemoveResult {
    pub name: String,
    pub full_name: String,
    pub ok: bool,
    pub message: String,
}

#[derive(Deserialize)]
struct RawAppx {
    #[serde(rename = "Name")]
    name: Option<String>,
    #[serde(rename = "PackageFullName")]
    full_name: Option<String>,
    #[serde(rename = "Publisher")]
    publisher: Option<String>,
    #[serde(rename = "Version")]
    version: Option<String>,
}

/// Core runtime, shell and Store packages that must never be offered for removal.
const PROTECTED_PREFIXES: &[&str] = &[
    "microsoft.windowsstore",
    "microsoft.storepurchaseapp",
    "microsoft.desktopappinstaller",
    "microsoft.sechealthui",
    "microsoft.vclibs",
    "microsoft.ui.xaml",
    "microsoft.net.native",
    "microsoft.windowsappruntime",
    "microsoft.services.store.engagement",
    "microsoft.aad.brokerplugin",
    "microsoft.accountscontrol",
    "microsoft.asynctextservice",
    "microsoft.bioenrollment",
    "microsoft.creddialoghost",
    "microsoft.ecapp",
    "microsoft.lockapp",
    "microsoft.win32webviewhost",
    "microsoft.windows.shellexperiencehost",
    "microsoft.windows.startmenuexperiencehost",
    "microsoft.windows.cloudexperiencehost",
    "microsoft.windows.oobenetworkcaptiveportal",
    "microsoft.windows.oobenetworkconnectionflow",
    "microsoft.windows.search",
    "microsoft.windows.apprep.chxapp",
    "microsoft.windowscalculator",
    "microsoft.windowsterminal",
    "windows.cbs",
    "windows.immersivecontrolpanel",
    "windows.printdialog",
];

/// Curated preinstalled Windows bloatware packages: (name_substring_lower, friendly_label, description).
const BLOAT_CATALOG: &[(&str, &str, &str)] = &[
    ("clipchamp.clipchamp", "Clipchamp Video Editor", "Preinstalled cloud video editor"),
    ("microsoft.bingnews", "Microsoft News", "Bing News feed app"),
    ("microsoft.bingweather", "MSN Weather", "Bing Weather tile/widget app"),
    ("microsoft.bingfinance", "MSN Money", "Bing Finance news app"),
    ("microsoft.bingsports", "MSN Sports", "Bing Sports app"),
    ("microsoft.bingsearch", "Microsoft Bing Search", "Bing search web companion"),
    ("microsoft.microsoftsolitairecollection", "Microsoft Solitaire", "Preinstalled ad-supported card games"),
    ("microsoft.microsoftofficehub", "Microsoft 365 / Office Hub", "Promotional Microsoft 365 launcher"),
    ("microsoft.gethelp", "Get Help", "Microsoft support web wrapper"),
    ("microsoft.getstarted", "Microsoft Tips", "Windows onboarding tips app"),
    ("microsoft.windowsfeedbackhub", "Feedback Hub", "Diagnostic feedback uploader"),
    ("microsoft.people", "Microsoft People", "Legacy contacts viewer"),
    ("microsoft.skypeapp", "Skype", "Preinstalled Skype client"),
    ("microsoftteams", "Microsoft Teams (Consumer)", "Personal Teams chat client"),
    ("microsoft.yourphone", "Phone Link", "Background phone sync daemon"),
    ("microsoft.copilot", "Microsoft Copilot", "AI sidebar UWP companion"),
    ("microsoftwindows.client.webexperience", "Windows Widgets (WebExperience)", "Runs background WebView2 for Widgets"),
    ("microsoft.outlookforwindows", "New Outlook (Web)", "WebView2-based Outlook client"),
    ("microsoft.todos", "Microsoft To Do", "Preinstalled tasks app"),
    ("microsoft.powerautomatedesktop", "Power Automate Desktop", "Preinstalled RPA automation suite"),
    ("microsoft.549981c3f5f10", "Cortana", "Legacy Cortana assistant"),
    ("microsoft.mixedreality.portal", "Mixed Reality Portal", "VR headset portal"),
    ("microsoft.microsoft3dviewer", "3D Viewer", "Preinstalled 3D model viewer"),
    ("microsoft.mspaint3d", "Paint 3D", "Legacy 3D paint app"),
    ("microsoft.print3d", "Print 3D", "3D printing companion"),
    ("microsoft.zunemusic", "Media Player / Groove", "Preinstalled music player"),
    ("microsoft.zunevideo", "Movies & TV", "Microsoft Store video store app"),
    ("microsoft.windowsmaps", "Windows Maps", "Offline maps viewer"),
    ("microsoft.windowscommunicationsapps", "Mail & Calendar", "Legacy Windows Mail client"),
    ("microsoft.xboxgamingoverlay", "Xbox Game Bar Overlay", "In-game overlay process"),
    ("microsoft.xboxgameoverlay", "Xbox Game Overlay", "Xbox overlay runtime"),
    ("microsoft.xboxspeechtotextoverlay", "Xbox Speech-to-Text", "Xbox accessibility overlay"),
    ("microsoft.gamingapp", "Xbox App", "Xbox Store & Game Pass launcher"),
    ("microsoft.xbox.tcui", "Xbox Live In-Game UI", "Xbox Live overlay dialog"),
    ("microsoftcorporationii.quickassist", "Quick Assist", "Remote support viewer"),
    ("microsoftcorporationii.microsoftfamily", "Microsoft Family", "Family Safety companion"),
    ("microsoft.windows.devhome", "Dev Home", "Preinstalled developer dashboard"),
    ("microsoft.windows.ai.copilot.provider", "Copilot Provider", "AI provider package"),
    ("disney", "Disney+ Stub", "Preinstalled streaming promo app"),
    ("spotifyab.spotifymusic", "Spotify Stub", "Preinstalled Spotify Store app"),
    ("bytedance", "TikTok Stub", "Preinstalled social promo app"),
    ("facebook", "Facebook / Instagram Stub", "Preinstalled social promo app"),
    ("king.com", "Candy Crush", "Preinstalled casual game"),
];

pub fn is_protected(name: &str) -> bool {
    let low = name.to_lowercase();
    PROTECTED_PREFIXES.iter().any(|p| low == *p || low.starts_with(p))
}

fn classify(name: &str) -> (bool, String, String) {
    let low = name.to_lowercase();
    for (needle, label, desc) in BLOAT_CATALOG {
        if low.contains(needle) {
            return (true, (*label).to_string(), (*desc).to_string());
        }
    }
    let clean = name
        .strip_prefix("Microsoft.")
        .or_else(|| name.strip_prefix("MicrosoftCorporationII."))
        .or_else(|| name.strip_prefix("MicrosoftWindows."))
        .unwrap_or(name)
        .to_string();
    (false, clean, "Installed Microsoft Store / UWP package".into())
}

fn is_valid_pkg_token(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 260
        && s.chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | '+' | '~'))
}

pub fn list() -> Result<Vec<AppxEntry>, String> {
    let ps = r#"@((Get-AppxPackage | Where-Object { -not $_.IsFramework -and -not $_.NonRemovable } | Select-Object Name, PackageFullName, Publisher, Version)) | ConvertTo-Json -Compress"#;
    let mut cmd = Command::new("powershell.exe");
    cmd.args(["-NoProfile", "-NonInteractive", "-Command", ps]);
    win::hide_console(&mut cmd);
    let out = cmd.output().map_err(|e| format!("powershell: {e}"))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if err.is_empty() {
            format!("Get-AppxPackage failed ({})", out.status)
        } else {
            err.chars().take(240).collect()
        });
    }
    let raw_str = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if raw_str.is_empty() || raw_str == "null" {
        return Ok(Vec::new());
    }
    let parsed: Vec<RawAppx> = if raw_str.starts_with('[') {
        serde_json::from_str(&raw_str).map_err(|e| format!("parse appx json: {e}"))?
    } else {
        let one: RawAppx =
            serde_json::from_str(&raw_str).map_err(|e| format!("parse appx json: {e}"))?;
        vec![one]
    };

    let mut entries = Vec::new();
    for item in parsed {
        let name = item.name.unwrap_or_default();
        let full_name = item.full_name.unwrap_or_default();
        if name.is_empty() || full_name.is_empty() || is_protected(&name) {
            continue;
        }
        let publisher = item.publisher.unwrap_or_default();
        let microsoft = publisher.to_lowercase().contains("microsoft")
            || name.to_lowercase().starts_with("microsoft");
        let (bloat, label, desc) = classify(&name);
        entries.push(AppxEntry {
            name,
            full_name,
            version: item.version.unwrap_or_default(),
            publisher,
            label,
            desc,
            bloat,
            microsoft,
        });
    }

    // Bloatware first, then alphabetical by label
    entries.sort_by(|a, b| {
        b.bloat
            .cmp(&a.bloat)
            .then_with(|| a.label.to_lowercase().cmp(&b.label.to_lowercase()))
    });
    Ok(entries)
}

pub fn remove_batch(
    packages: &[(String, String)],
    deprovision: bool,
    dry_run: bool,
) -> Vec<AppxRemoveResult> {
    let mut results = Vec::with_capacity(packages.len());
    for (name, full_name) in packages {
        if is_protected(name) {
            results.push(AppxRemoveResult {
                name: name.clone(),
                full_name: full_name.clone(),
                ok: false,
                message: "refused: protected system or Store package".into(),
            });
            continue;
        }
        if !is_valid_pkg_token(name) || !is_valid_pkg_token(full_name) {
            results.push(AppxRemoveResult {
                name: name.clone(),
                full_name: full_name.clone(),
                ok: false,
                message: "invalid package identifier".into(),
            });
            continue;
        }
        if dry_run {
            results.push(AppxRemoveResult {
                name: name.clone(),
                full_name: full_name.clone(),
                ok: true,
                message: if deprovision {
                    "dry run: would remove package & deprovision".into()
                } else {
                    "dry run: would remove package for current user".into()
                },
            });
            continue;
        }

        let ps = format!("Remove-AppxPackage -Package '{full_name}' -ErrorAction Stop");
        let mut cmd = Command::new("powershell.exe");
        cmd.args(["-NoProfile", "-NonInteractive", "-Command", &ps]);
        win::hide_console(&mut cmd);
        match cmd.output() {
            Ok(out) if out.status.success() => {
                let mut msg = "removed".to_string();
                if deprovision && win::is_elevated() {
                    let dp = format!(
                        "Get-AppxProvisionedPackage -Online | Where-Object {{ $_.DisplayName -eq '{name}' }} | Remove-AppxProvisionedPackage -Online -ErrorAction SilentlyContinue | Out-Null"
                    );
                    let mut c2 = Command::new("powershell.exe");
                    c2.args(["-NoProfile", "-NonInteractive", "-Command", &dp]);
                    win::hide_console(&mut c2);
                    if let Ok(o2) = c2.output() {
                        if o2.status.success() {
                            msg.push_str(" + deprovisioned");
                        }
                    }
                }
                results.push(AppxRemoveResult {
                    name: name.clone(),
                    full_name: full_name.clone(),
                    ok: true,
                    message: msg,
                });
            }
            Ok(out) => {
                let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
                results.push(AppxRemoveResult {
                    name: name.clone(),
                    full_name: full_name.clone(),
                    ok: false,
                    message: if err.is_empty() {
                        format!("Remove-AppxPackage exited with {}", out.status)
                    } else {
                        err.lines().next().unwrap_or(&err).chars().take(200).collect()
                    },
                });
            }
            Err(e) => {
                results.push(AppxRemoveResult {
                    name: name.clone(),
                    full_name: full_name.clone(),
                    ok: false,
                    message: format!("powershell error: {e}"),
                });
            }
        }
    }
    results
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn protects_critical_store_and_shell_packages() {
        assert!(is_protected("Microsoft.WindowsStore"));
        assert!(is_protected("Microsoft.VCLibs.140.00"));
        assert!(is_protected("Microsoft.DesktopAppInstaller"));
        assert!(is_protected("Microsoft.SecHealthUI"));
        assert!(!is_protected("Clipchamp.Clipchamp"));
        assert!(!is_protected("Microsoft.BingNews"));
    }

    #[test]
    fn classifies_bloatware_and_rejects_bad_tokens() {
        let (bloat, label, _) = classify("Clipchamp.Clipchamp");
        assert!(bloat);
        assert!(label.contains("Clipchamp"));

        assert!(is_valid_pkg_token("Clipchamp.Clipchamp_2.9.0.0_neutral__yxz26nhyzhsrt"));
        assert!(!is_valid_pkg_token("foo; calc.exe"));
        assert!(!is_valid_pkg_token("foo'bar"));
    }

    #[test]
    fn remove_batch_refuses_protected_even_in_dry_run() {
        let res = remove_batch(
            &[(
                "Microsoft.WindowsStore".into(),
                "Microsoft.WindowsStore_1.0_x64__8wekyb3d8bbwe".into(),
            )],
            false,
            true,
        );
        assert_eq!(res.len(), 1);
        assert!(!res[0].ok);
        assert!(res[0].message.contains("protected"));
    }
}
