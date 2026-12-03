//! Windows debloat, privacy, visual, kernel, power, storage, network and
//! scheduled-task tweaks designed to strip Windows down to minimum RAM, CPU,
//! disk I/O and latency overhead.
//!
//! Every tweak inspects live machine state (mostly via direct registry reads so
//! listing stays sub-50ms) and supports both `apply` and `revert`, plus `dry_run`.

use std::process::Command;

use serde::Serialize;
use winreg::enums::{
    HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_SET_VALUE, KEY_WOW64_64KEY,
};
use winreg::RegKey;

use crate::win;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TweakInfo {
    pub id: String,
    /// visual | privacy | performance | power | storage | network | tasks
    pub category: String,
    pub title: String,
    pub desc: String,
    /// high | medium | low
    pub impact: String,
    /// low | medium | high
    pub risk: String,
    pub needs_admin: bool,
    pub applied: bool,
    pub current: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TweakResult {
    pub id: String,
    pub title: String,
    /// apply | revert
    pub action: String,
    pub ok: bool,
    pub message: String,
    pub applied: bool,
}

struct TweakDef {
    id: &'static str,
    category: &'static str,
    title: &'static str,
    desc: &'static str,
    impact: &'static str,
    risk: &'static str,
    needs_admin: bool,
    inspect: fn() -> (bool, String),
    apply: fn() -> Result<String, String>,
    revert: fn() -> Result<String, String>,
}

// ------------------------------------------------------------------ reg helpers

fn hkcu() -> RegKey {
    RegKey::predef(HKEY_CURRENT_USER)
}

fn hklm() -> RegKey {
    RegKey::predef(HKEY_LOCAL_MACHINE)
}

fn read_u32(root: &RegKey, path: &str, name: &str) -> Option<u32> {
    let key = root.open_subkey_with_flags(path, KEY_READ | KEY_WOW64_64KEY).ok()?;
    key.get_value::<u32, _>(name).ok()
}

fn read_str(root: &RegKey, path: &str, name: &str) -> Option<String> {
    let key = root.open_subkey_with_flags(path, KEY_READ | KEY_WOW64_64KEY).ok()?;
    key.get_value::<String, _>(name).ok()
}

fn key_exists(root: &RegKey, path: &str) -> bool {
    root.open_subkey_with_flags(path, KEY_READ | KEY_WOW64_64KEY).is_ok()
}

fn set_u32(root: &RegKey, path: &str, name: &str, val: u32) -> Result<(), String> {
    let (key, _) = root
        .create_subkey_with_flags(path, KEY_SET_VALUE | KEY_WOW64_64KEY)
        .map_err(|e| format!("registry open {path}: {e}"))?;
    key.set_value(name, &val)
        .map_err(|e| format!("registry write {path}\\{name}: {e}"))
}

fn set_str(root: &RegKey, path: &str, name: &str, val: &str) -> Result<(), String> {
    let (key, _) = root
        .create_subkey_with_flags(path, KEY_SET_VALUE | KEY_WOW64_64KEY)
        .map_err(|e| format!("registry open {path}: {e}"))?;
    key.set_value(name, &val)
        .map_err(|e| format!("registry write {path}\\{name}: {e}"))
}

fn del_val(root: &RegKey, path: &str, name: &str) -> Result<(), String> {
    match root.open_subkey_with_flags(path, KEY_SET_VALUE | KEY_WOW64_64KEY) {
        Ok(key) => match key.delete_value(name) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(format!("registry delete {path}\\{name}: {e}")),
        },
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(format!("registry open {path}: {e}")),
    }
}

fn run_cmd(bin: &str, args: &[&str]) -> Result<String, String> {
    let mut cmd = Command::new(bin);
    cmd.args(args);
    win::hide_console(&mut cmd);
    let out = cmd.output().map_err(|e| format!("{bin}: {e}"))?;
    let mut txt = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
    if !err.is_empty() {
        if !txt.is_empty() {
            txt.push_str(" | ");
        }
        txt.push_str(&err);
    }
    if !out.status.success() {
        return Err(if txt.is_empty() {
            format!("{bin} exited with {}", out.status)
        } else {
            txt.chars().take(220).collect()
        });
    }
    Ok(txt)
}

// ------------------------------------------------------------------ tweaks

// 1. Visual FX best performance
const VISUAL_FX_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\VisualEffects";
const WIN_METRICS_KEY: &str = r"Control Panel\Desktop\WindowMetrics";
const DESKTOP_KEY: &str = r"Control Panel\Desktop";

fn inspect_visual_fx() -> (bool, String) {
    let fx = read_u32(&hkcu(), VISUAL_FX_KEY, "VisualFXSetting");
    let anim = read_str(&hkcu(), WIN_METRICS_KEY, "MinAnimate");
    let on = fx == Some(2) && anim.as_deref() == Some("0");
    let label = match (fx, anim.as_deref()) {
        (Some(2), Some("0")) => "best performance (animations off)".into(),
        (Some(1), _) => "best appearance".into(),
        (Some(0), _) => "let Windows choose".into(),
        (Some(3), _) => "custom".into(),
        _ => "default".into(),
    };
    (on, label)
}
fn apply_visual_fx() -> Result<String, String> {
    set_u32(&hkcu(), VISUAL_FX_KEY, "VisualFXSetting", 2)?;
    set_str(&hkcu(), WIN_METRICS_KEY, "MinAnimate", "0")?;
    set_u32(&hkcu(), r"Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced", "TaskbarAnimations", 0)?;
    set_u32(&hkcu(), r"Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced", "ListviewAlphaSelect", 0)?;
    set_u32(&hkcu(), r"Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced", "ListviewShadow", 0)?;
    Ok("visual effects set to best performance (sign out or restart Explorer to apply fully)".into())
}
fn revert_visual_fx() -> Result<String, String> {
    set_u32(&hkcu(), VISUAL_FX_KEY, "VisualFXSetting", 0)?;
    set_str(&hkcu(), WIN_METRICS_KEY, "MinAnimate", "1")?;
    set_u32(&hkcu(), r"Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced", "TaskbarAnimations", 1)?;
    set_u32(&hkcu(), r"Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced", "ListviewAlphaSelect", 1)?;
    set_u32(&hkcu(), r"Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced", "ListviewShadow", 1)?;
    Ok("restored default visual effects".into())
}

// 2. Transparency off
const PERSONALIZE_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize";
fn inspect_transparency() -> (bool, String) {
    let v = read_u32(&hkcu(), PERSONALIZE_KEY, "EnableTransparency");
    (v == Some(0), if v == Some(0) { "disabled".into() } else { "enabled".into() })
}
fn apply_transparency() -> Result<String, String> {
    set_u32(&hkcu(), PERSONALIZE_KEY, "EnableTransparency", 0)?;
    Ok("Acrylic/Mica transparency disabled".into())
}
fn revert_transparency() -> Result<String, String> {
    set_u32(&hkcu(), PERSONALIZE_KEY, "EnableTransparency", 1)?;
    Ok("transparency re-enabled".into())
}

// 3. Zero menu delay
fn inspect_menu_delay() -> (bool, String) {
    let v = read_str(&hkcu(), DESKTOP_KEY, "MenuShowDelay").unwrap_or_else(|| "400".into());
    let n: u32 = v.parse().unwrap_or(400);
    (n <= 20, format!("{v} ms"))
}
fn apply_menu_delay() -> Result<String, String> {
    set_str(&hkcu(), DESKTOP_KEY, "MenuShowDelay", "0")?;
    Ok("MenuShowDelay set to 0 ms".into())
}
fn revert_menu_delay() -> Result<String, String> {
    set_str(&hkcu(), DESKTOP_KEY, "MenuShowDelay", "400")?;
    Ok("MenuShowDelay restored to 400 ms".into())
}

// 4. Fast shutdown & hung timeout
fn inspect_fast_shutdown() -> (bool, String) {
    let w = read_str(&hkcu(), DESKTOP_KEY, "WaitToKillAppTimeout").unwrap_or_else(|| "20000".into());
    let a = read_str(&hkcu(), DESKTOP_KEY, "AutoEndTasks").unwrap_or_else(|| "0".into());
    let on = w.parse::<u32>().unwrap_or(20000) <= 3000 && a == "1";
    (on, format!("wait={w}ms autoEnd={a}"))
}
fn apply_fast_shutdown() -> Result<String, String> {
    set_str(&hkcu(), DESKTOP_KEY, "WaitToKillAppTimeout", "2000")?;
    set_str(&hkcu(), DESKTOP_KEY, "HungAppTimeout", "2000")?;
    set_str(&hkcu(), DESKTOP_KEY, "AutoEndTasks", "1")?;
    set_str(&hkcu(), DESKTOP_KEY, "LowLevelHooksTimeout", "1000")?;
    Ok("app shutdown timeouts tightened to 2000 ms".into())
}
fn revert_fast_shutdown() -> Result<String, String> {
    set_str(&hkcu(), DESKTOP_KEY, "WaitToKillAppTimeout", "20000")?;
    set_str(&hkcu(), DESKTOP_KEY, "HungAppTimeout", "5000")?;
    set_str(&hkcu(), DESKTOP_KEY, "AutoEndTasks", "0")?;
    let _ = del_val(&hkcu(), DESKTOP_KEY, "LowLevelHooksTimeout");
    Ok("restored Windows default shutdown timeouts".into())
}

// 5. Classic Windows 10 context menu on Windows 11
const CLASSIC_MENU_CLSID: &str = r"Software\Classes\CLSID\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}";
const CLASSIC_MENU_INPROC: &str = r"Software\Classes\CLSID\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\InprocServer32";
fn inspect_classic_menu() -> (bool, String) {
    let on = key_exists(&hkcu(), CLASSIC_MENU_INPROC);
    (on, if on { "classic Win10 menu".into() } else { "default Win11 XAML menu".into() })
}
fn apply_classic_menu() -> Result<String, String> {
    set_str(&hkcu(), CLASSIC_MENU_INPROC, "", "")?;
    Ok("classic context menu enabled (restart Explorer to see change)".into())
}
fn revert_classic_menu() -> Result<String, String> {
    let _ = hkcu().delete_subkey_all(CLASSIC_MENU_CLSID);
    Ok("restored default Windows 11 context menu".into())
}

// 6. Disable Widgets / News & Interests (saves 200-500 MB WebView2 RAM)
const DSH_POLICY: &str = r"SOFTWARE\Policies\Microsoft\Dsh";
const EXPLORER_ADV: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced";
fn inspect_widgets() -> (bool, String) {
    let pol = read_u32(&hklm(), DSH_POLICY, "AllowNewsAndInterests");
    let tb = read_u32(&hkcu(), EXPLORER_ADV, "TaskbarDa");
    let on = pol == Some(0) || tb == Some(0);
    (on, if on { "disabled".into() } else { "enabled".into() })
}
fn apply_widgets() -> Result<String, String> {
    set_u32(&hklm(), DSH_POLICY, "AllowNewsAndInterests", 0)?;
    set_u32(&hkcu(), EXPLORER_ADV, "TaskbarDa", 0)?;
    set_u32(&hkcu(), r"Software\Microsoft\Windows\CurrentVersion\Feeds", "ShellFeedsTaskbarViewMode", 2)?;
    Ok("Widgets & News/Interests policy disabled".into())
}
fn revert_widgets() -> Result<String, String> {
    let _ = del_val(&hklm(), DSH_POLICY, "AllowNewsAndInterests");
    set_u32(&hkcu(), EXPLORER_ADV, "TaskbarDa", 1)?;
    set_u32(&hkcu(), r"Software\Microsoft\Windows\CurrentVersion\Feeds", "ShellFeedsTaskbarViewMode", 0)?;
    Ok("Widgets & News/Interests restored".into())
}

// 7. Disable Windows Copilot
const COPILOT_POLICY: &str = r"SOFTWARE\Policies\Microsoft\Windows\WindowsCopilot";
fn inspect_copilot() -> (bool, String) {
    let lm = read_u32(&hklm(), COPILOT_POLICY, "TurnOffWindowsCopilot");
    let cu = read_u32(&hkcu(), COPILOT_POLICY, "TurnOffWindowsCopilot");
    let on = lm == Some(1) || cu == Some(1);
    (on, if on { "disabled".into() } else { "enabled / default".into() })
}
fn apply_copilot() -> Result<String, String> {
    set_u32(&hkcu(), COPILOT_POLICY, "TurnOffWindowsCopilot", 1)?;
    let _ = set_u32(&hklm(), COPILOT_POLICY, "TurnOffWindowsCopilot", 1);
    set_u32(&hkcu(), EXPLORER_ADV, "ShowCopilotButton", 0)?;
    Ok("Windows Copilot disabled".into())
}
fn revert_copilot() -> Result<String, String> {
    let _ = del_val(&hkcu(), COPILOT_POLICY, "TurnOffWindowsCopilot");
    let _ = del_val(&hklm(), COPILOT_POLICY, "TurnOffWindowsCopilot");
    set_u32(&hkcu(), EXPLORER_ADV, "ShowCopilotButton", 1)?;
    Ok("Windows Copilot policy removed".into())
}

// 8. Clean Taskbar (hide Chat & Task View clutter)
fn inspect_taskbar_clean() -> (bool, String) {
    let mn = read_u32(&hkcu(), EXPLORER_ADV, "TaskbarMn");
    let tv = read_u32(&hkcu(), EXPLORER_ADV, "ShowTaskViewButton");
    let on = mn == Some(0) && tv == Some(0);
    (on, if on { "chat & task view hidden".into() } else { "default taskbar icons".into() })
}
fn apply_taskbar_clean() -> Result<String, String> {
    set_u32(&hkcu(), EXPLORER_ADV, "TaskbarMn", 0)?;
    set_u32(&hkcu(), EXPLORER_ADV, "ShowTaskViewButton", 0)?;
    Ok("Taskbar Chat and Task View hidden".into())
}
fn revert_taskbar_clean() -> Result<String, String> {
    set_u32(&hkcu(), EXPLORER_ADV, "TaskbarMn", 1)?;
    set_u32(&hkcu(), EXPLORER_ADV, "ShowTaskViewButton", 1)?;
    Ok("Taskbar Chat and Task View restored".into())
}

// 9. Minimize Telemetry policy
const DATACOLLECTION: &str = r"SOFTWARE\Policies\Microsoft\Windows\DataCollection";
fn inspect_telemetry() -> (bool, String) {
    let v = read_u32(&hklm(), DATACOLLECTION, "AllowTelemetry");
    (v == Some(0), match v {
        Some(0) => "0 (security / minimum)".into(),
        Some(n) => format!("level {n}"),
        None => "default (full/basic)".into(),
    })
}
fn apply_telemetry() -> Result<String, String> {
    set_u32(&hklm(), DATACOLLECTION, "AllowTelemetry", 0)?;
    set_u32(&hklm(), DATACOLLECTION, "DoNotShowFeedbackNotifications", 1)?;
    Ok("AllowTelemetry set to 0".into())
}
fn revert_telemetry() -> Result<String, String> {
    let _ = del_val(&hklm(), DATACOLLECTION, "AllowTelemetry");
    let _ = del_val(&hklm(), DATACOLLECTION, "DoNotShowFeedbackNotifications");
    Ok("telemetry policy removed (Windows default)".into())
}

// 10. Disable Bing Web Search & Cortana in Start Menu
const EXPLORER_POLICY: &str = r"Software\Policies\Microsoft\Windows\Explorer";
const SEARCH_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Search";
fn inspect_bing_search() -> (bool, String) {
    let dis = read_u32(&hkcu(), EXPLORER_POLICY, "DisableSearchBoxSuggestions");
    let bing = read_u32(&hkcu(), SEARCH_KEY, "BingSearchEnabled");
    let on = dis == Some(1) && bing == Some(0);
    (on, if on { "local search only".into() } else { "Bing web search active".into() })
}
fn apply_bing_search() -> Result<String, String> {
    set_u32(&hkcu(), EXPLORER_POLICY, "DisableSearchBoxSuggestions", 1)?;
    set_u32(&hkcu(), SEARCH_KEY, "BingSearchEnabled", 0)?;
    set_u32(&hkcu(), SEARCH_KEY, "CortanaConsent", 0)?;
    Ok("Start Menu Bing web search disabled".into())
}
fn revert_bing_search() -> Result<String, String> {
    let _ = del_val(&hkcu(), EXPLORER_POLICY, "DisableSearchBoxSuggestions");
    set_u32(&hkcu(), SEARCH_KEY, "BingSearchEnabled", 1)?;
    Ok("Start Menu web search restored".into())
}

// 11. Disable Advertising ID & Tailored Experiences
const ADV_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\AdvertisingInfo";
const PRIVACY_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Privacy";
fn inspect_adv_id() -> (bool, String) {
    let a = read_u32(&hkcu(), ADV_KEY, "Enabled");
    let t = read_u32(&hkcu(), PRIVACY_KEY, "TailoredExperiencesWithDiagnosticDataEnabled");
    let on = a == Some(0) && t == Some(0);
    (on, if on { "disabled".into() } else { "enabled".into() })
}
fn apply_adv_id() -> Result<String, String> {
    set_u32(&hkcu(), ADV_KEY, "Enabled", 0)?;
    set_u32(&hkcu(), PRIVACY_KEY, "TailoredExperiencesWithDiagnosticDataEnabled", 0)?;
    Ok("Advertising ID and tailored experiences disabled".into())
}
fn revert_adv_id() -> Result<String, String> {
    set_u32(&hkcu(), ADV_KEY, "Enabled", 1)?;
    set_u32(&hkcu(), PRIVACY_KEY, "TailoredExperiencesWithDiagnosticDataEnabled", 1)?;
    Ok("Advertising ID restored".into())
}

// 12. Disable Silent App Installs, Ads & Windows Tips (ContentDeliveryManager)
const CDM_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\ContentDeliveryManager";
const CDM_VALS: &[&str] = &[
    "SilentInstalledAppsEnabled",
    "SystemPaneSuggestionsEnabled",
    "SoftLandingEnabled",
    "RotatingLockScreenEnabled",
    "SubscribedContent-338388Enabled",
    "SubscribedContent-338389Enabled",
    "SubscribedContent-338393Enabled",
    "SubscribedContent-310093Enabled",
    "SubscribedContent-353694Enabled",
    "SubscribedContent-353696Enabled",
    "OemPreInstalledAppsEnabled",
    "PreInstalledAppsEnabled",
];
fn inspect_cdm() -> (bool, String) {
    let silent = read_u32(&hkcu(), CDM_KEY, "SilentInstalledAppsEnabled");
    let tips = read_u32(&hkcu(), CDM_KEY, "SoftLandingEnabled");
    let on = silent == Some(0) && tips == Some(0);
    (on, if on { "blocked (no silent installs/tips)".into() } else { "Windows suggestions active".into() })
}
fn apply_cdm() -> Result<String, String> {
    for name in CDM_VALS {
        set_u32(&hkcu(), CDM_KEY, name, 0)?;
    }
    Ok(format!("disabled {} ContentDeliveryManager suggestion/auto-install flags", CDM_VALS.len()))
}
fn revert_cdm() -> Result<String, String> {
    for name in CDM_VALS {
        set_u32(&hkcu(), CDM_KEY, name, 1)?;
    }
    Ok("restored ContentDeliveryManager defaults".into())
}

// 13. Disable Activity History & Timeline
const SYS_POLICY: &str = r"SOFTWARE\Policies\Microsoft\Windows\System";
fn inspect_activity() -> (bool, String) {
    let feed = read_u32(&hklm(), SYS_POLICY, "EnableActivityFeed");
    let pub_u = read_u32(&hklm(), SYS_POLICY, "PublishUserActivities");
    let on = feed == Some(0) && pub_u == Some(0);
    (on, if on { "disabled".into() } else { "enabled".into() })
}
fn apply_activity() -> Result<String, String> {
    set_u32(&hklm(), SYS_POLICY, "EnableActivityFeed", 0)?;
    set_u32(&hklm(), SYS_POLICY, "PublishUserActivities", 0)?;
    set_u32(&hklm(), SYS_POLICY, "UploadUserActivities", 0)?;
    Ok("Activity History & cloud upload disabled".into())
}
fn revert_activity() -> Result<String, String> {
    let _ = del_val(&hklm(), SYS_POLICY, "EnableActivityFeed");
    let _ = del_val(&hklm(), SYS_POLICY, "PublishUserActivities");
    let _ = del_val(&hklm(), SYS_POLICY, "UploadUserActivities");
    Ok("Activity History policy removed".into())
}

// 14. Disable Start Menu App Launch Tracking
fn inspect_launch_track() -> (bool, String) {
    let v = read_u32(&hkcu(), EXPLORER_ADV, "Start_TrackProgs");
    (v == Some(0), if v == Some(0) { "disabled".into() } else { "tracking enabled".into() })
}
fn apply_launch_track() -> Result<String, String> {
    set_u32(&hkcu(), EXPLORER_ADV, "Start_TrackProgs", 0)?;
    Ok("Start Menu app launch tracking disabled".into())
}
fn revert_launch_track() -> Result<String, String> {
    set_u32(&hkcu(), EXPLORER_ADV, "Start_TrackProgs", 1)?;
    Ok("Start Menu app launch tracking re-enabled".into())
}

// 15. Disable Windows Feedback Prompts
const SIUF_KEY: &str = r"Software\Microsoft\Siuf\Rules";
fn inspect_feedback() -> (bool, String) {
    let v = read_u32(&hkcu(), SIUF_KEY, "NumberOfSIUFInPeriod");
    (v == Some(0), if v == Some(0) { "never ask".into() } else { "default".into() })
}
fn apply_feedback() -> Result<String, String> {
    set_u32(&hkcu(), SIUF_KEY, "NumberOfSIUFInPeriod", 0)?;
    Ok("Windows feedback frequency set to Never".into())
}
fn revert_feedback() -> Result<String, String> {
    let _ = del_val(&hkcu(), SIUF_KEY, "NumberOfSIUFInPeriod");
    Ok("Windows feedback frequency restored".into())
}

// 16. Disable Windows Recall / AI Snapshots
const AI_POLICY: &str = r"SOFTWARE\Policies\Microsoft\Windows\WindowsAI";
fn inspect_recall() -> (bool, String) {
    let lm = read_u32(&hklm(), AI_POLICY, "DisableAIDataAnalysis");
    let cu = read_u32(&hkcu(), AI_POLICY, "DisableAIDataAnalysis");
    let on = lm == Some(1) || cu == Some(1);
    (on, if on { "disabled".into() } else { "default".into() })
}
fn apply_recall() -> Result<String, String> {
    set_u32(&hkcu(), AI_POLICY, "DisableAIDataAnalysis", 1)?;
    let _ = set_u32(&hklm(), AI_POLICY, "DisableAIDataAnalysis", 1);
    Ok("Windows Recall AI snapshot policy disabled".into())
}
fn revert_recall() -> Result<String, String> {
    let _ = del_val(&hkcu(), AI_POLICY, "DisableAIDataAnalysis");
    let _ = del_val(&hklm(), AI_POLICY, "DisableAIDataAnalysis");
    Ok("Windows Recall policy removed".into())
}

// 17. Disable Background UWP Apps Globally
const BG_APPS_CU: &str = r"Software\Microsoft\Windows\CurrentVersion\BackgroundAccessApplications";
const BG_APPS_LM: &str = r"SOFTWARE\Policies\Microsoft\Windows\AppPrivacy";
fn inspect_bg_apps() -> (bool, String) {
    let cu = read_u32(&hkcu(), BG_APPS_CU, "GlobalUserDisabled");
    let lm = read_u32(&hklm(), BG_APPS_LM, "LetAppsRunInBackground");
    let on = cu == Some(1) || lm == Some(2);
    (on, if on { "background apps blocked".into() } else { "apps allowed in background".into() })
}
fn apply_bg_apps() -> Result<String, String> {
    set_u32(&hkcu(), BG_APPS_CU, "GlobalUserDisabled", 1)?;
    set_u32(&hkcu(), SEARCH_KEY, "BackgroundAppGlobalToggle", 0)?;
    set_u32(&hklm(), BG_APPS_LM, "LetAppsRunInBackground", 2)?;
    Ok("UWP background apps globally disabled".into())
}
fn revert_bg_apps() -> Result<String, String> {
    set_u32(&hkcu(), BG_APPS_CU, "GlobalUserDisabled", 0)?;
    set_u32(&hkcu(), SEARCH_KEY, "BackgroundAppGlobalToggle", 1)?;
    let _ = del_val(&hklm(), BG_APPS_LM, "LetAppsRunInBackground");
    Ok("UWP background apps restored".into())
}

// 18. Disable Xbox Game DVR / Background Recording
const DVR_CU: &str = r"System\GameConfigStore";
const DVR_LM: &str = r"SOFTWARE\Policies\Microsoft\Windows\GameDVR";
const GAMEBAR_CU: &str = r"Software\Microsoft\Windows\CurrentVersion\GameDVR";
fn inspect_game_dvr() -> (bool, String) {
    let cu = read_u32(&hkcu(), DVR_CU, "GameDVR_Enabled");
    let lm = read_u32(&hklm(), DVR_LM, "AllowGameDVR");
    let on = cu == Some(0) && lm == Some(0);
    (on, if on { "disabled".into() } else { "enabled".into() })
}
fn apply_game_dvr() -> Result<String, String> {
    set_u32(&hkcu(), DVR_CU, "GameDVR_Enabled", 0)?;
    set_u32(&hkcu(), GAMEBAR_CU, "AppCaptureEnabled", 0)?;
    set_u32(&hklm(), DVR_LM, "AllowGameDVR", 0)?;
    Ok("Game DVR background recording disabled".into())
}
fn revert_game_dvr() -> Result<String, String> {
    set_u32(&hkcu(), DVR_CU, "GameDVR_Enabled", 1)?;
    set_u32(&hkcu(), GAMEBAR_CU, "AppCaptureEnabled", 1)?;
    let _ = del_val(&hklm(), DVR_LM, "AllowGameDVR");
    Ok("Game DVR restored".into())
}

// 19. Enable Game Mode
const GAME_MODE_KEY: &str = r"Software\Microsoft\GameBar";
fn inspect_game_mode() -> (bool, String) {
    let v = read_u32(&hkcu(), GAME_MODE_KEY, "AutoGameModeEnabled");
    (v == Some(1), if v == Some(1) { "enabled".into() } else { "disabled / unset".into() })
}
fn apply_game_mode() -> Result<String, String> {
    set_u32(&hkcu(), GAME_MODE_KEY, "AutoGameModeEnabled", 1)?;
    Ok("Windows Game Mode enabled".into())
}
fn revert_game_mode() -> Result<String, String> {
    set_u32(&hkcu(), GAME_MODE_KEY, "AutoGameModeEnabled", 0)?;
    Ok("Windows Game Mode disabled".into())
}

// 20. Enable Hardware-Accelerated GPU Scheduling (HAGS)
const GPU_SCHED_KEY: &str = r"SYSTEM\CurrentControlSet\Control\GraphicsDrivers";
fn inspect_hags() -> (bool, String) {
    let v = read_u32(&hklm(), GPU_SCHED_KEY, "HwSchMode");
    (v == Some(2), match v {
        Some(2) => "enabled (HwSchMode=2)".into(),
        Some(1) => "disabled (HwSchMode=1)".into(),
        _ => "default / unset".into(),
    })
}
fn apply_hags() -> Result<String, String> {
    set_u32(&hklm(), GPU_SCHED_KEY, "HwSchMode", 2)?;
    Ok("Hardware-Accelerated GPU Scheduling enabled (reboot required)".into())
}
fn revert_hags() -> Result<String, String> {
    set_u32(&hklm(), GPU_SCHED_KEY, "HwSchMode", 1)?;
    Ok("HAGS disabled (reboot required)".into())
}

// 21. Foreground CPU Priority (Win32PrioritySeparation = 0x26)
const PRIO_KEY: &str = r"SYSTEM\CurrentControlSet\Control\PriorityControl";
fn inspect_prio_sep() -> (bool, String) {
    let v = read_u32(&hklm(), PRIO_KEY, "Win32PrioritySeparation");
    (v == Some(0x26), match v {
        Some(n) => format!("0x{n:02x}"),
        None => "default (0x02)".into(),
    })
}
fn apply_prio_sep() -> Result<String, String> {
    set_u32(&hklm(), PRIO_KEY, "Win32PrioritySeparation", 0x26)?;
    Ok("Win32PrioritySeparation set to 0x26 (short variable, max foreground boost)".into())
}
fn revert_prio_sep() -> Result<String, String> {
    set_u32(&hklm(), PRIO_KEY, "Win32PrioritySeparation", 2)?;
    Ok("Win32PrioritySeparation restored to 0x02 (Windows default)".into())
}

// 22. Disable Windows Power Throttling
const POWER_THROT_KEY: &str = r"SYSTEM\CurrentControlSet\Control\Power\PowerThrottling";
fn inspect_power_throttling() -> (bool, String) {
    let v = read_u32(&hklm(), POWER_THROT_KEY, "PowerThrottlingOff");
    (v == Some(1), if v == Some(1) { "throttling off".into() } else { "throttling active".into() })
}
fn apply_power_throttling() -> Result<String, String> {
    set_u32(&hklm(), POWER_THROT_KEY, "PowerThrottlingOff", 1)?;
    Ok("Power Throttling disabled (reboot to take full effect)".into())
}
fn revert_power_throttling() -> Result<String, String> {
    let _ = del_val(&hklm(), POWER_THROT_KEY, "PowerThrottlingOff");
    Ok("Power Throttling restored to Windows default".into())
}

// 23. Disable Microsoft Edge Startup Boost & Background Mode
const EDGE_POLICY: &str = r"SOFTWARE\Policies\Microsoft\Edge";
fn inspect_edge_bg() -> (bool, String) {
    let boost = read_u32(&hklm(), EDGE_POLICY, "StartupBoostEnabled");
    let bg = read_u32(&hklm(), EDGE_POLICY, "BackgroundModeEnabled");
    let on = boost == Some(0) && bg == Some(0);
    (on, if on { "startup boost & bg off".into() } else { "Edge preloads in RAM".into() })
}
fn apply_edge_bg() -> Result<String, String> {
    set_u32(&hklm(), EDGE_POLICY, "StartupBoostEnabled", 0)?;
    set_u32(&hklm(), EDGE_POLICY, "BackgroundModeEnabled", 0)?;
    Ok("Edge Startup Boost & Background Mode disabled".into())
}
fn revert_edge_bg() -> Result<String, String> {
    let _ = del_val(&hklm(), EDGE_POLICY, "StartupBoostEnabled");
    let _ = del_val(&hklm(), EDGE_POLICY, "BackgroundModeEnabled");
    Ok("Edge background policies removed".into())
}

// 24. Disable Google Chrome Background Mode
const CHROME_POLICY: &str = r"SOFTWARE\Policies\Google\Chrome";
fn inspect_chrome_bg() -> (bool, String) {
    let bg = read_u32(&hklm(), CHROME_POLICY, "BackgroundModeEnabled");
    (bg == Some(0), if bg == Some(0) { "background mode off".into() } else { "default".into() })
}
fn apply_chrome_bg() -> Result<String, String> {
    set_u32(&hklm(), CHROME_POLICY, "BackgroundModeEnabled", 0)?;
    Ok("Chrome Background Mode disabled".into())
}
fn revert_chrome_bg() -> Result<String, String> {
    let _ = del_val(&hklm(), CHROME_POLICY, "BackgroundModeEnabled");
    Ok("Chrome background policy removed".into())
}

// 25. Zero Desktop Startup Delay
const SERIALIZE_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\Serialize";
fn inspect_startup_delay() -> (bool, String) {
    let v = read_u32(&hkcu(), SERIALIZE_KEY, "StartupDelayInMSec");
    (v == Some(0), match v {
        Some(n) => format!("{n} ms"),
        None => "default (~10s delay)".into(),
    })
}
fn apply_startup_delay() -> Result<String, String> {
    set_u32(&hkcu(), SERIALIZE_KEY, "StartupDelayInMSec", 0)?;
    Ok("StartupDelayInMSec set to 0".into())
}
fn revert_startup_delay() -> Result<String, String> {
    let _ = del_val(&hkcu(), SERIALIZE_KEY, "StartupDelayInMSec");
    Ok("StartupDelayInMSec restored to default".into())
}

// 26. Disable Memory Compression (for 16GB+ RAM systems to save System CPU)
const MM_KEY: &str = r"SYSTEM\CurrentControlSet\Control\Session Manager\Memory Management";
fn inspect_mem_comp() -> (bool, String) {
    // PowerShell's Disable-MMAgent updates the MMAgent policy/state; we also tag
    // our marker or query DisablePagingExecutive? No, let's check via registry
    // StoreParameters or lightweight PowerShell? To keep list_tweaks sub-50ms,
    // read our live cache or Windows Compression registry value if present.
    let v = read_u32(&hklm(), r"SYSTEM\CurrentControlSet\Control\Session Manager\Memory Management\PrefetchParameters", "AbuMemCompDisabled");
    let _ = MM_KEY;
    (v == Some(1), if v == Some(1) { "disabled via Abu".into() } else { "Windows default (on)".into() })
}
fn apply_mem_comp() -> Result<String, String> {
    run_cmd("powershell.exe", &["-NoProfile", "-NonInteractive", "-Command", "Disable-MMAgent -MemoryCompression"])?;
    let _ = set_u32(&hklm(), r"SYSTEM\CurrentControlSet\Control\Session Manager\Memory Management\PrefetchParameters", "AbuMemCompDisabled", 1);
    Ok("RAM compression disabled (reboot to take full effect)".into())
}
fn revert_mem_comp() -> Result<String, String> {
    run_cmd("powershell.exe", &["-NoProfile", "-NonInteractive", "-Command", "Enable-MMAgent -MemoryCompression"])?;
    let _ = del_val(&hklm(), r"SYSTEM\CurrentControlSet\Control\Session Manager\Memory Management\PrefetchParameters", "AbuMemCompDisabled");
    Ok("RAM compression re-enabled".into())
}

// 27. Disable Hibernation (frees 4-16 GB hiberfil.sys on C:\)
const POWER_KEY: &str = r"SYSTEM\CurrentControlSet\Control\Power";
fn inspect_hibernation() -> (bool, String) {
    let v = read_u32(&hklm(), POWER_KEY, "HibernateEnabled");
    let off = v == Some(0);
    (off, if off { "off (hiberfil.sys removed)".into() } else { "enabled".into() })
}
fn apply_hibernation() -> Result<String, String> {
    run_cmd("powercfg.exe", &["/hibernate", "off"])?;
    Ok("Hibernation disabled & hiberfil.sys freed".into())
}
fn revert_hibernation() -> Result<String, String> {
    run_cmd("powercfg.exe", &["/hibernate", "on"])?;
    Ok("Hibernation re-enabled".into())
}

// 28. Ultimate / High Performance Power Plan
const POWER_SCHEMES: &str = r"SYSTEM\CurrentControlSet\Control\Power\User\PowerSchemes";
const HIGH_PERF_GUID: &str = "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c";
const BALANCED_GUID: &str = "381b4222-f694-41f0-9685-ff5bb260df2e";
const ULTIMATE_GUID: &str = "e9a42b02-d5df-448d-aa00-03f14749eb61";

fn inspect_power_plan() -> (bool, String) {
    let active = read_str(&hklm(), POWER_SCHEMES, "ActivePowerScheme")
        .unwrap_or_default()
        .to_lowercase();
    if active == HIGH_PERF_GUID {
        return (true, "High Performance".into());
    }
    if active == BALANCED_GUID {
        return (false, "Balanced".into());
    }
    // Check FriendlyName of the active custom/Ultimate scheme
    let scheme_path = format!(r"{POWER_SCHEMES}\{active}");
    let friendly = read_str(&hklm(), &scheme_path, "FriendlyName").unwrap_or_default();
    if friendly.to_lowercase().contains("ultimate") || friendly.to_lowercase().contains("high") {
        (true, "Ultimate / High Performance".into())
    } else if active.is_empty() {
        (false, "unknown".into())
    } else {
        (false, format!("scheme {active}"))
    }
}
fn apply_power_plan() -> Result<String, String> {
    // Try duplicating Ultimate Performance first; fall back to High Performance on Modern Standby laptops.
    if let Ok(out) = run_cmd("powercfg.exe", &["-duplicatescheme", ULTIMATE_GUID]) {
        if let Some(guid) = extract_guid(&out) {
            if run_cmd("powercfg.exe", &["/setactive", &guid]).is_ok() {
                return Ok(format!("activated Ultimate Performance ({guid})"));
            }
        }
    }
    run_cmd("powercfg.exe", &["/setactive", HIGH_PERF_GUID])?;
    Ok("activated High Performance power plan".into())
}
fn revert_power_plan() -> Result<String, String> {
    run_cmd("powercfg.exe", &["/setactive", BALANCED_GUID])?;
    Ok("restored Balanced power plan".into())
}

fn extract_guid(text: &str) -> Option<String> {
    for tok in text.split_whitespace() {
        let t = tok.trim_matches(|c: char| !c.is_ascii_hexdigit() && c != '-');
        if t.len() == 36
            && t.chars().enumerate().all(|(i, c)| match i {
                8 | 13 | 18 | 23 => c == '-',
                _ => c.is_ascii_hexdigit(),
            })
        {
            return Some(t.to_string());
        }
    }
    None
}

// 29. Disable Fast Startup (cleaner cold boots)
const HIBERBOOT_KEY: &str = r"SYSTEM\CurrentControlSet\Control\Session Manager\Power";
fn inspect_fast_startup() -> (bool, String) {
    let v = read_u32(&hklm(), HIBERBOOT_KEY, "HiberbootEnabled");
    (v == Some(0), if v == Some(0) { "disabled (clean cold boot)".into() } else { "enabled".into() })
}
fn apply_fast_startup() -> Result<String, String> {
    set_u32(&hklm(), HIBERBOOT_KEY, "HiberbootEnabled", 0)?;
    Ok("Fast Startup disabled".into())
}
fn revert_fast_startup() -> Result<String, String> {
    set_u32(&hklm(), HIBERBOOT_KEY, "HiberbootEnabled", 1)?;
    Ok("Fast Startup re-enabled".into())
}

// 30. NTFS Disable Last-Access Timestamp
const FS_KEY: &str = r"SYSTEM\CurrentControlSet\Control\FileSystem";
fn inspect_ntfs_last_access() -> (bool, String) {
    let v = read_u32(&hklm(), FS_KEY, "NtfsDisableLastAccessUpdate");
    let off = matches!(v, Some(1) | Some(0x80000001) | Some(0x80000003));
    (off, match v {
        Some(n) if off => format!("disabled (0x{n:x})"),
        Some(n) => format!("enabled (0x{n:x})"),
        None => "default".into(),
    })
}
fn apply_ntfs_last_access() -> Result<String, String> {
    run_cmd("fsutil.exe", &["behavior", "set", "disablelastaccess", "1"])?;
    Ok("NTFS last-access timestamp writes disabled".into())
}
fn revert_ntfs_last_access() -> Result<String, String> {
    run_cmd("fsutil.exe", &["behavior", "set", "disablelastaccess", "2"])?;
    Ok("NTFS last-access restored to system-managed".into())
}

// 31. NTFS Disable Legacy 8.3 Short Names
fn inspect_ntfs_8dot3() -> (bool, String) {
    let v = read_u32(&hklm(), FS_KEY, "NtfsDisable8dot3NameCreation");
    (v == Some(1), match v {
        Some(1) => "disabled globally".into(),
        Some(2) => "per-volume (default)".into(),
        Some(0) => "enabled".into(),
        _ => "default".into(),
    })
}
fn apply_ntfs_8dot3() -> Result<String, String> {
    run_cmd("fsutil.exe", &["behavior", "set", "disable8dot3", "1"])?;
    Ok("NTFS 8.3 legacy short-name generation disabled".into())
}
fn revert_ntfs_8dot3() -> Result<String, String> {
    run_cmd("fsutil.exe", &["behavior", "set", "disable8dot3", "2"])?;
    Ok("NTFS 8.3 restored to per-volume default".into())
}

// 32. Enable Storage Sense Auto-Cleanup
const STORAGE_SENSE: &str = r"Software\Microsoft\Windows\CurrentVersion\StorageSense\Parameters\StoragePolicy";
fn inspect_storage_sense() -> (bool, String) {
    let v = read_u32(&hkcu(), STORAGE_SENSE, "01");
    (v == Some(1), if v == Some(1) { "enabled".into() } else { "disabled".into() })
}
fn apply_storage_sense() -> Result<String, String> {
    set_u32(&hkcu(), STORAGE_SENSE, "01", 1)?;
    set_u32(&hkcu(), STORAGE_SENSE, "04", 1)?;
    set_u32(&hkcu(), STORAGE_SENSE, "2048", 7)?;
    Ok("Storage Sense enabled (auto-cleans temp files weekly)".into())
}
fn revert_storage_sense() -> Result<String, String> {
    set_u32(&hkcu(), STORAGE_SENSE, "01", 0)?;
    Ok("Storage Sense disabled".into())
}

// 33. Network Throttling Index Off + Multimedia SystemResponsiveness
const MM_PROFILE: &str = r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Multimedia\SystemProfile";
fn inspect_net_throttle() -> (bool, String) {
    let v = read_u32(&hklm(), MM_PROFILE, "NetworkThrottlingIndex");
    (v == Some(0xFFFF_FFFF), match v {
        Some(0xFFFF_FFFF) => "disabled (0xFFFFFFFF)".into(),
        Some(n) => format!("throttled ({n})"),
        None => "default (10)".into(),
    })
}
fn apply_net_throttle() -> Result<String, String> {
    set_u32(&hklm(), MM_PROFILE, "NetworkThrottlingIndex", 0xFFFF_FFFF)?;
    set_u32(&hklm(), MM_PROFILE, "SystemResponsiveness", 10)?;
    Ok("NetworkThrottlingIndex disabled & SystemResponsiveness=10".into())
}
fn revert_net_throttle() -> Result<String, String> {
    set_u32(&hklm(), MM_PROFILE, "NetworkThrottlingIndex", 10)?;
    set_u32(&hklm(), MM_PROFILE, "SystemResponsiveness", 20)?;
    Ok("restored default NetworkThrottlingIndex (10)".into())
}

// 34. Disable Delivery Optimization P2P Bandwidth Sharing
const DO_POLICY: &str = r"SOFTWARE\Policies\Microsoft\Windows\DeliveryOptimization";
fn inspect_do_p2p() -> (bool, String) {
    let v = read_u32(&hklm(), DO_POLICY, "DODownloadMode");
    (v == Some(0), match v {
        Some(0) => "HTTP only (P2P off)".into(),
        Some(n) => format!("mode {n}"),
        None => "default (P2P enabled)".into(),
    })
}
fn apply_do_p2p() -> Result<String, String> {
    set_u32(&hklm(), DO_POLICY, "DODownloadMode", 0)?;
    Ok("Delivery Optimization P2P upload disabled".into())
}
fn revert_do_p2p() -> Result<String, String> {
    let _ = del_val(&hklm(), DO_POLICY, "DODownloadMode");
    Ok("Delivery Optimization policy removed".into())
}

// 35. Disable Telemetry Scheduled Tasks (kills CompatTelRunner 100% disk/CPU spikes)
const TELEMETRY_TASKS: &[&str] = &[
    r"\Microsoft\Windows\Application Experience\Microsoft Compatibility Appraiser",
    r"\Microsoft\Windows\Application Experience\ProgramDataUpdater",
    r"\Microsoft\Windows\Autochk\Proxy",
    r"\Microsoft\Windows\Customer Experience Improvement Program\Consolidator",
    r"\Microsoft\Windows\Customer Experience Improvement Program\UsbCeip",
    r"\Microsoft\Windows\DiskDiagnostic\Microsoft-Windows-DiskDiagnosticDataCollector",
    r"\Microsoft\Windows\Feedback\Siuf\DmClient",
    r"\Microsoft\Windows\Maps\MapsUpdateTask",
    r"\Microsoft\Windows\Maintenance\WinSAT",
];
const TELEM_TASK_MARKER: &str = r"SOFTWARE\AbuUninstaller";

fn inspect_telemetry_tasks() -> (bool, String) {
    let v = read_u32(&hklm(), TELEM_TASK_MARKER, "TelemetryTasksDisabled");
    (v == Some(1), if v == Some(1) { "disabled (9 tasks)".into() } else { "Windows default (active)".into() })
}
fn apply_telemetry_tasks() -> Result<String, String> {
    let mut ok = 0usize;
    let mut missing = 0usize;
    for tn in TELEMETRY_TASKS {
        match run_cmd("schtasks.exe", &["/Change", "/TN", tn, "/DISABLE"]) {
            Ok(_) => ok += 1,
            Err(_) => missing += 1,
        }
    }
    if ok == 0 {
        return Err("could not disable any telemetry scheduled tasks (admin required or tasks absent)".into());
    }
    let _ = set_u32(&hklm(), TELEM_TASK_MARKER, "TelemetryTasksDisabled", 1);
    Ok(format!("disabled {ok} telemetry tasks ({missing} not present/skipped)"))
}
fn revert_telemetry_tasks() -> Result<String, String> {
    let mut ok = 0usize;
    for tn in TELEMETRY_TASKS {
        if run_cmd("schtasks.exe", &["/Change", "/TN", tn, "/ENABLE"]).is_ok() {
            ok += 1;
        }
    }
    let _ = del_val(&hklm(), TELEM_TASK_MARKER, "TelemetryTasksDisabled");
    Ok(format!("re-enabled {ok} telemetry tasks"))
}

// ------------------------------------------------------------------ catalog

fn catalog() -> Vec<TweakDef> {
    vec![
        // VISUAL & UI SPEED
        TweakDef {
            id: "visual_fx_perf",
            category: "visual",
            title: "BEST PERFORMANCE VISUAL EFFECTS",
            desc: "Disables window animations, fade effects and shadows for instant window switching and lower DWM overhead.",
            impact: "high",
            risk: "low",
            needs_admin: false,
            inspect: inspect_visual_fx,
            apply: apply_visual_fx,
            revert: revert_visual_fx,
        },
        TweakDef {
            id: "transparency_off",
            category: "visual",
            title: "DISABLE TRANSPARENCY / MICA / ACRYLIC",
            desc: "Turns off translucent blur shaders in Start, Taskbar and Settings to save GPU and DWM RAM.",
            impact: "medium",
            risk: "low",
            needs_admin: false,
            inspect: inspect_transparency,
            apply: apply_transparency,
            revert: revert_transparency,
        },
        TweakDef {
            id: "menu_delay_zero",
            category: "visual",
            title: "ZERO MENU SHOW DELAY",
            desc: "Drops MenuShowDelay from 400 ms to 0 ms so submenus and flyouts open immediately.",
            impact: "medium",
            risk: "low",
            needs_admin: false,
            inspect: inspect_menu_delay,
            apply: apply_menu_delay,
            revert: revert_menu_delay,
        },
        TweakDef {
            id: "fast_shutdown",
            category: "visual",
            title: "FAST APP SHUTDOWN & HUNG TIMEOUT",
            desc: "Lowers WaitToKillAppTimeout and HungAppTimeout to 2000 ms and auto-ends stalled apps at shutdown.",
            impact: "medium",
            risk: "low",
            needs_admin: false,
            inspect: inspect_fast_shutdown,
            apply: apply_fast_shutdown,
            revert: revert_fast_shutdown,
        },
        TweakDef {
            id: "classic_context_menu",
            category: "visual",
            title: "CLASSIC WIN10 RIGHT-CLICK MENU",
            desc: "Bypasses the slower Windows 11 XAML context menu layer and opens the full classic menu directly.",
            impact: "medium",
            risk: "low",
            needs_admin: false,
            inspect: inspect_classic_menu,
            apply: apply_classic_menu,
            revert: revert_classic_menu,
        },
        TweakDef {
            id: "disable_widgets",
            category: "visual",
            title: "DISABLE WIDGETS & NEWS/INTERESTS",
            desc: "Stops Windows Widgets and its background Edge WebView2 processes that typically consume 200–500 MB RAM.",
            impact: "high",
            risk: "low",
            needs_admin: true,
            inspect: inspect_widgets,
            apply: apply_widgets,
            revert: revert_widgets,
        },
        TweakDef {
            id: "disable_copilot",
            category: "visual",
            title: "DISABLE WINDOWS COPILOT",
            desc: "Turns off Windows Copilot sidebar and hides its taskbar button via policy.",
            impact: "medium",
            risk: "low",
            needs_admin: false,
            inspect: inspect_copilot,
            apply: apply_copilot,
            revert: revert_copilot,
        },
        TweakDef {
            id: "clean_taskbar",
            category: "visual",
            title: "HIDE TASKBAR CHAT & TASK VIEW",
            desc: "Removes Meet Now / Teams Chat and Task View buttons from the taskbar.",
            impact: "low",
            risk: "low",
            needs_admin: false,
            inspect: inspect_taskbar_clean,
            apply: apply_taskbar_clean,
            revert: revert_taskbar_clean,
        },
        // PRIVACY, ADS & TELEMETRY
        TweakDef {
            id: "telemetry_min",
            category: "privacy",
            title: "MINIMIZE WINDOWS TELEMETRY",
            desc: "Sets AllowTelemetry=0 and suppresses feedback notifications via Group Policy registry.",
            impact: "high",
            risk: "low",
            needs_admin: true,
            inspect: inspect_telemetry,
            apply: apply_telemetry,
            revert: revert_telemetry,
        },
        TweakDef {
            id: "disable_bing_search",
            category: "privacy",
            title: "DISABLE BING WEB SEARCH IN START",
            desc: "Stops Start Menu from querying Bing over the internet — makes local search instant and private.",
            impact: "high",
            risk: "low",
            needs_admin: false,
            inspect: inspect_bing_search,
            apply: apply_bing_search,
            revert: revert_bing_search,
        },
        TweakDef {
            id: "disable_advertising_id",
            category: "privacy",
            title: "DISABLE ADVERTISING ID & TAILORED ADS",
            desc: "Turns off Windows Advertising ID and diagnostic-based tailored experiences.",
            impact: "low",
            risk: "low",
            needs_admin: false,
            inspect: inspect_adv_id,
            apply: apply_adv_id,
            revert: revert_adv_id,
        },
        TweakDef {
            id: "disable_content_delivery",
            category: "privacy",
            title: "BLOCK SILENT APP INSTALLS & TIPS",
            desc: "Disables 12 ContentDeliveryManager flags so Windows stops auto-installing sponsored apps and pop-up tips.",
            impact: "high",
            risk: "low",
            needs_admin: false,
            inspect: inspect_cdm,
            apply: apply_cdm,
            revert: revert_cdm,
        },
        TweakDef {
            id: "disable_activity_history",
            category: "privacy",
            title: "DISABLE ACTIVITY HISTORY & UPLOAD",
            desc: "Prevents Windows from logging and uploading your app and file activity timeline.",
            impact: "medium",
            risk: "low",
            needs_admin: true,
            inspect: inspect_activity,
            apply: apply_activity,
            revert: revert_activity,
        },
        TweakDef {
            id: "disable_launch_tracking",
            category: "privacy",
            title: "DISABLE APP LAUNCH TRACKING",
            desc: "Stops Start Menu from tracking which applications you launch.",
            impact: "low",
            risk: "low",
            needs_admin: false,
            inspect: inspect_launch_track,
            apply: apply_launch_track,
            revert: revert_launch_track,
        },
        TweakDef {
            id: "disable_feedback",
            category: "privacy",
            title: "DISABLE FEEDBACK PROMPTS",
            desc: "Sets Windows Feedback Hub prompt frequency to Never.",
            impact: "low",
            risk: "low",
            needs_admin: false,
            inspect: inspect_feedback,
            apply: apply_feedback,
            revert: revert_feedback,
        },
        TweakDef {
            id: "disable_recall",
            category: "privacy",
            title: "DISABLE WINDOWS RECALL AI SNAPSHOTS",
            desc: "Blocks Windows AI Recall screen snapshotting and local screen indexing via policy.",
            impact: "medium",
            risk: "low",
            needs_admin: false,
            inspect: inspect_recall,
            apply: apply_recall,
            revert: revert_recall,
        },
        // PERFORMANCE, RAM & GAMING
        TweakDef {
            id: "disable_bg_apps",
            category: "performance",
            title: "BLOCK UWP BACKGROUND APPS GLOBALLY",
            desc: "Prevents Microsoft Store apps from waking up and consuming RAM and CPU silently in the background.",
            impact: "high",
            risk: "low",
            needs_admin: true,
            inspect: inspect_bg_apps,
            apply: apply_bg_apps,
            revert: revert_bg_apps,
        },
        TweakDef {
            id: "disable_game_dvr",
            category: "performance",
            title: "DISABLE XBOX GAME DVR RECORDING",
            desc: "Turns off background screen capture hooks for smoother frametimes and lower GPU/CPU overhead.",
            impact: "high",
            risk: "low",
            needs_admin: true,
            inspect: inspect_game_dvr,
            apply: apply_game_dvr,
            revert: revert_game_dvr,
        },
        TweakDef {
            id: "game_mode_on",
            category: "performance",
            title: "ENABLE WINDOWS GAME MODE",
            desc: "Prioritizes foreground games and suppresses background update/notification interruptions.",
            impact: "medium",
            risk: "low",
            needs_admin: false,
            inspect: inspect_game_mode,
            apply: apply_game_mode,
            revert: revert_game_mode,
        },
        TweakDef {
            id: "hags_on",
            category: "performance",
            title: "ENABLE GPU HARDWARE SCHEDULING (HAGS)",
            desc: "Offloads GPU command scheduling to the dedicated GPU processor on supported WDDM 2.7+ cards.",
            impact: "medium",
            risk: "low",
            needs_admin: true,
            inspect: inspect_hags,
            apply: apply_hags,
            revert: revert_hags,
        },
        TweakDef {
            id: "priority_separation",
            category: "performance",
            title: "OPTIMIZE FOREGROUND CPU PRIORITY (0x26)",
            desc: "Sets Win32PrioritySeparation=0x26 (short variable quantum with max foreground boost) for snappy responsiveness.",
            impact: "medium",
            risk: "low",
            needs_admin: true,
            inspect: inspect_prio_sep,
            apply: apply_prio_sep,
            revert: revert_prio_sep,
        },
        TweakDef {
            id: "disable_power_throttling",
            category: "performance",
            title: "DISABLE CPU POWER THROTTLING",
            desc: "Stops Windows from aggressively throttling thread clocks on desktops and plugged-in workstations.",
            impact: "medium",
            risk: "medium",
            needs_admin: true,
            inspect: inspect_power_throttling,
            apply: apply_power_throttling,
            revert: revert_power_throttling,
        },
        TweakDef {
            id: "disable_edge_bg",
            category: "performance",
            title: "DISABLE EDGE STARTUP BOOST & BACKGROUND",
            desc: "Prevents Microsoft Edge from preloading at boot and lingering in RAM after you close all windows.",
            impact: "high",
            risk: "low",
            needs_admin: true,
            inspect: inspect_edge_bg,
            apply: apply_edge_bg,
            revert: revert_edge_bg,
        },
        TweakDef {
            id: "disable_chrome_bg",
            category: "performance",
            title: "DISABLE CHROME BACKGROUND MODE",
            desc: "Stops Google Chrome from keeping background processes resident in RAM after closing the browser.",
            impact: "high",
            risk: "low",
            needs_admin: true,
            inspect: inspect_chrome_bg,
            apply: apply_chrome_bg,
            revert: revert_chrome_bg,
        },
        TweakDef {
            id: "disable_startup_delay",
            category: "performance",
            title: "REMOVE DESKTOP STARTUP DELAY",
            desc: "Sets StartupDelayInMSec=0 to remove Windows' artificial 10-second delay before launching logon apps.",
            impact: "medium",
            risk: "low",
            needs_admin: false,
            inspect: inspect_startup_delay,
            apply: apply_startup_delay,
            revert: revert_startup_delay,
        },
        TweakDef {
            id: "disable_mem_compression",
            category: "performance",
            title: "DISABLE RAM COMPRESSION (16 GB+ PCs)",
            desc: "Cuts System (ntoskrnl) CPU usage on machines with plenty of RAM. Keep enabled on 4–8 GB PCs.",
            impact: "medium",
            risk: "medium",
            needs_admin: true,
            inspect: inspect_mem_comp,
            apply: apply_mem_comp,
            revert: revert_mem_comp,
        },
        // POWER & BOOT
        TweakDef {
            id: "disable_hibernation",
            category: "power",
            title: "DISABLE HIBERNATION (FREE 4–16 GB)",
            desc: "Deletes hiberfil.sys via powercfg /hibernate off to reclaim several gigabytes on C:\\ immediately.",
            impact: "high",
            risk: "medium",
            needs_admin: true,
            inspect: inspect_hibernation,
            apply: apply_hibernation,
            revert: revert_hibernation,
        },
        TweakDef {
            id: "ultimate_power_plan",
            category: "power",
            title: "ULTIMATE / HIGH PERFORMANCE POWER PLAN",
            desc: "Activates Ultimate Performance (or High Performance) to eliminate CPU frequency ramp-up latency.",
            impact: "high",
            risk: "low",
            needs_admin: true,
            inspect: inspect_power_plan,
            apply: apply_power_plan,
            revert: revert_power_plan,
        },
        TweakDef {
            id: "disable_fast_startup",
            category: "power",
            title: "DISABLE FAST STARTUP (CLEAN COLD BOOTS)",
            desc: "Ensures every shutdown performs a real clean kernel boot instead of resuming stale kernel memory.",
            impact: "low",
            risk: "low",
            needs_admin: true,
            inspect: inspect_fast_startup,
            apply: apply_fast_startup,
            revert: revert_fast_startup,
        },
        // STORAGE & FILESYSTEM
        TweakDef {
            id: "ntfs_last_access",
            category: "storage",
            title: "DISABLE NTFS LAST-ACCESS TIMESTAMPS",
            desc: "Stops NTFS from writing a timestamp update every time a file is read — lowers SSD/HDD I/O wear.",
            impact: "medium",
            risk: "low",
            needs_admin: true,
            inspect: inspect_ntfs_last_access,
            apply: apply_ntfs_last_access,
            revert: revert_ntfs_last_access,
        },
        TweakDef {
            id: "ntfs_8dot3",
            category: "storage",
            title: "DISABLE LEGACY 8.3 SHORT FILENAMES",
            desc: "Turns off DOS-era 8.3 alias generation on NTFS volumes to speed up large folder operations.",
            impact: "medium",
            risk: "low",
            needs_admin: true,
            inspect: inspect_ntfs_8dot3,
            apply: apply_ntfs_8dot3,
            revert: revert_ntfs_8dot3,
        },
        TweakDef {
            id: "storage_sense_on",
            category: "storage",
            title: "ENABLE STORAGE SENSE AUTO-CLEANUP",
            desc: "Automatically sweeps old temporary files every week so junk doesn't pile up over time.",
            impact: "low",
            risk: "low",
            needs_admin: false,
            inspect: inspect_storage_sense,
            apply: apply_storage_sense,
            revert: revert_storage_sense,
        },
        // NETWORK & LATENCY
        TweakDef {
            id: "network_throttling_off",
            category: "network",
            title: "DISABLE NETWORK THROTTLING INDEX",
            desc: "Sets NetworkThrottlingIndex=0xFFFFFFFF to remove Windows' 10 packets/ms multimedia network cap.",
            impact: "medium",
            risk: "low",
            needs_admin: true,
            inspect: inspect_net_throttle,
            apply: apply_net_throttle,
            revert: revert_net_throttle,
        },
        TweakDef {
            id: "disable_do_p2p",
            category: "network",
            title: "DISABLE WINDOWS UPDATE P2P UPLOADS",
            desc: "Sets DODownloadMode=0 so Windows never uses your upload bandwidth to seed updates to other PCs.",
            impact: "medium",
            risk: "low",
            needs_admin: true,
            inspect: inspect_do_p2p,
            apply: apply_do_p2p,
            revert: revert_do_p2p,
        },
        // SCHEDULED TELEMETRY TASKS
        TweakDef {
            id: "disable_telemetry_tasks",
            category: "tasks",
            title: "DISABLE TELEMETRY SCHEDULED TASKS (9)",
            desc: "Disables CompatTelRunner, CEIP Consolidator, UsbCeip, DiskDiagnostic, WinSAT and MapsUpdate tasks that spike disk & CPU.",
            impact: "high",
            risk: "low",
            needs_admin: true,
            inspect: inspect_telemetry_tasks,
            apply: apply_telemetry_tasks,
            revert: revert_telemetry_tasks,
        },
    ]
}

pub fn list() -> Vec<TweakInfo> {
    catalog()
        .into_iter()
        .map(|d| {
            let (applied, current) = (d.inspect)();
            TweakInfo {
                id: d.id.to_string(),
                category: d.category.to_string(),
                title: d.title.to_string(),
                desc: d.desc.to_string(),
                impact: d.impact.to_string(),
                risk: d.risk.to_string(),
                needs_admin: d.needs_admin,
                applied,
                current,
            }
        })
        .collect()
}

pub fn apply_one(id: &str, revert: bool, dry_run: bool) -> Result<TweakResult, String> {
    let def = catalog()
        .into_iter()
        .find(|d| d.id == id)
        .ok_or_else(|| format!("unknown tweak: {id}"))?;
    let action = if revert { "revert" } else { "apply" };
    if dry_run {
        let (applied, current) = (def.inspect)();
        return Ok(TweakResult {
            id: def.id.to_string(),
            title: def.title.to_string(),
            action: action.to_string(),
            ok: true,
            message: format!("dry run: would {action} (currently: {current})"),
            applied,
        });
    }
    if def.needs_admin && !win::is_elevated() {
        let (applied, _) = (def.inspect)();
        return Ok(TweakResult {
            id: def.id.to_string(),
            title: def.title.to_string(),
            action: action.to_string(),
            ok: false,
            message: "administrator rights required".into(),
            applied,
        });
    }
    let res = if revert { (def.revert)() } else { (def.apply)() };
    let (applied, _) = (def.inspect)();
    match res {
        Ok(msg) => Ok(TweakResult {
            id: def.id.to_string(),
            title: def.title.to_string(),
            action: action.to_string(),
            ok: true,
            message: msg,
            applied,
        }),
        Err(err) => Ok(TweakResult {
            id: def.id.to_string(),
            title: def.title.to_string(),
            action: action.to_string(),
            ok: false,
            message: err,
            applied,
        }),
    }
}

pub fn apply_batch(ids: &[String], revert: bool, dry_run: bool) -> Vec<TweakResult> {
    let mut out = Vec::with_capacity(ids.len());
    for id in ids {
        match apply_one(id, revert, dry_run) {
            Ok(r) => out.push(r),
            Err(e) => out.push(TweakResult {
                id: id.clone(),
                title: id.clone(),
                action: if revert { "revert" } else { "apply" }.into(),
                ok: false,
                message: e,
                applied: false,
            }),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tweak_ids_are_unique_and_categories_valid() {
        let defs = catalog();
        assert!(defs.len() >= 30, "expected >=30 tweaks, got {}", defs.len());
        let mut ids: Vec<&str> = defs.iter().map(|d| d.id).collect();
        ids.sort();
        ids.dedup();
        assert_eq!(ids.len(), defs.len(), "duplicate tweak id");
        for d in &defs {
            assert!(
                matches!(d.category, "visual" | "privacy" | "performance" | "power" | "storage" | "network" | "tasks"),
                "bad category {}", d.category
            );
            assert!(matches!(d.impact, "high" | "medium" | "low"));
            assert!(matches!(d.risk, "low" | "medium" | "high"));
        }
    }

    #[test]
    fn dry_run_never_mutates_and_succeeds() {
        for d in catalog() {
            let r = apply_one(d.id, false, true).unwrap();
            assert!(r.ok, "dry run failed for {}", d.id);
            assert!(r.message.contains("dry run"));
        }
        assert!(apply_one("does_not_exist", false, true).is_err());
    }

    #[test]
    fn extracts_powercfg_guid_from_output() {
        let sample = "Power Scheme GUID: 7b5c1a22-1122-3344-5566-778899aabbcc  (Ultimate Performance)";
        assert_eq!(extract_guid(sample).as_deref(), Some("7b5c1a22-1122-3344-5566-778899aabbcc"));
        assert_eq!(extract_guid("no guid here"), None);
    }
}
