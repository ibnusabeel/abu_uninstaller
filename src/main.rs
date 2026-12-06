//! Abu Uninstaller - root-and-branch Windows application remover.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod appx;
mod boot;
mod cleaner;
mod cli;
mod icons;
mod install;
mod model;
mod procs;
mod registry;
mod scanner;
mod services;
mod startup;
mod svcman;
mod tasks;
mod tweaks;
mod win;
mod update;

use std::sync::Mutex;

use tauri::image::Image;
use tauri::{Emitter, State};

use model::{AppEntry, GhostEntry, RemoveOptions, RemoveReport, ScanResult, SysInfo, VerifyResult};

struct AppState {
    apps: Mutex<Vec<AppEntry>>,
    last_removed: Mutex<Option<AppEntry>>,
}

impl AppState {
    fn find_for_verify(&self, id: &str) -> Option<AppEntry> {
        if let Ok(apps) = self.apps.lock() {
            if let Some(app) = apps.iter().find(|a| a.id == id) {
                return Some(app.clone());
            }
        }
        if let Ok(last) = self.last_removed.lock() {
            if let Some(app) = last.as_ref() {
                if app.id == id {
                    return Some(app.clone());
                }
            }
        }
        None
    }
}

/// What this process was started to do. The same binary is the app, the setup
/// program and the uninstaller; only the window and the IPC surface differ.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Mode {
    App,
    Install,
    Uninstall,
}

static MODE: std::sync::OnceLock<Mode> = std::sync::OnceLock::new();

fn mode() -> Mode {
    *MODE.get().unwrap_or(&Mode::App)
}

fn mode_name() -> &'static str {
    match mode() {
        Mode::App => "app",
        Mode::Install => "install",
        Mode::Uninstall => "uninstall",
    }
}

#[tauri::command]
fn list_apps(state: State<AppState>) -> Vec<AppEntry> {
    crate::boot::log("ipc: list_apps");
    let mut apps = state.apps.lock().unwrap();
    if apps.is_empty() {
        *apps = registry::enumerate();
    }
    apps.clone()
}

#[tauri::command]
fn refresh_apps(state: State<AppState>) -> Vec<AppEntry> {
    let fresh = registry::enumerate();
    let mut apps = state.apps.lock().unwrap();
    *apps = fresh.clone();
    fresh
}

#[tauri::command]
async fn app_icons(
    state: State<'_, AppState>,
    ids: Vec<String>,
) -> Result<std::collections::HashMap<String, String>, String> {
    let subset: Vec<AppEntry> = {
        let guard = state.apps.lock().unwrap();
        ids.iter()
            .filter_map(|id| guard.iter().find(|a| &a.id == id).cloned())
            .collect()
    };
    tauri::async_runtime::spawn_blocking(move || {
        let mut map = std::collections::HashMap::with_capacity(subset.len());
        for app in subset {
            if let Some(url) = icons::icon_for_app(&app) {
                map.insert(app.id, url);
            }
        }
        map
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn path_icons(
    paths: Vec<String>,
) -> Result<std::collections::HashMap<String, String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut map = std::collections::HashMap::with_capacity(paths.len());
        for p in paths {
            if let Some(url) = icons::icon_for_path(&p) {
                map.insert(p, url);
            }
        }
        map
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn scan_app(state: State<AppState>, id: String) -> Result<ScanResult, String> {
    let apps = state.apps.lock().unwrap();
    let app = apps.iter().find(|a| a.id == id).ok_or("app not found")?.clone();
    drop(apps);
    Ok(scanner::scan(&app))
}

#[tauri::command]
async fn run_removal(
    window: tauri::Window,
    state: State<'_, AppState>,
    id: String,
    options: RemoveOptions,
    targets: Vec<model::Target>,
) -> Result<RemoveReport, String> {
    let app = {
        let apps = state.apps.lock().unwrap();
        apps.iter().find(|a| a.id == id).ok_or("app not found")?.clone()
    };

    let emit = move |progress: model::Progress| {
        let _ = window.emit("remove:progress", progress);
    };
    let ctx = scanner::RemoveCtx {
        app: &app,
        opts: &options,
        emit: &emit,
    };
    let report = scanner::remove(&targets, &ctx);
    if !options.dry_run {
        if let Ok(mut last) = state.last_removed.lock() {
            *last = Some(app.clone());
        }
        // Re-enumerate the registry immediately after a real removal so the
        // cached list reflects what is actually left, even when a folder is
        // queued for reboot or a vendor uninstaller removed a different key.
        let fresh = registry::enumerate();
        if let Ok(mut apps) = state.apps.lock() {
            *apps = fresh;
        }
    }
    Ok(report)
}

#[tauri::command]
fn log_js(msg: String) {
    crate::boot::log(&format!("js: {msg}"));
}

#[tauri::command]
fn sys_info(state: State<AppState>) -> SysInfo {
    let count = {
        let mut apps = state.apps.lock().unwrap();
        if apps.is_empty() {
            *apps = registry::enumerate();
        }
        apps.len() as u64
    };
    SysInfo {
        elevated: win::is_elevated(),
        os: "Windows".to_string(),
        host: std::env::var("COMPUTERNAME").unwrap_or_else(|_| "localhost".into()),
        user: std::env::var("USERNAME").unwrap_or_else(|_| "operator".into()),
        total_apps: count,
        free_bytes: scanner::free_bytes(),
        engine_version: "2.2.1".to_string(),
    }
}

/// Hand this session over to an elevated copy. The unelevated window is
/// redundant the moment the new one exists, so it closes itself.
#[tauri::command]
fn elevate() -> bool {
    if win::relaunch_elevated() {
        std::thread::spawn(|| {
            std::thread::sleep(std::time::Duration::from_millis(700));
            std::process::exit(0);
        });
        true
    } else {
        false
    }
}

// ---------------------------------------------------------------- setup IPC

#[tauri::command]
fn app_mode() -> String {
    mode_name().to_string()
}

#[tauri::command]
fn install_plan(scope: String) -> install::Plan {
    install::plan(mode_name(), &scope)
}

/// The actual install/uninstall. File copies, COM shortcuts and registry writes
/// are all synchronous, so this is an async command only to stay off the UI
/// thread while it runs.
#[tauri::command]
async fn install_run(scope: String) -> install::Report {
    let sc = install::Scope::parse(&scope, win::is_elevated());
    crate::boot::log(&format!("install_run mode={} scope={}", mode_name(), sc.key()));
    if mode() == Mode::Uninstall {
        install::uninstall(sc)
    } else {
        install::install(sc)
    }
}

#[tauri::command]
fn install_launch(scope: String) -> bool {
    install::launch_installed(install::Scope::parse(&scope, win::is_elevated()))
}

#[tauri::command]
fn install_close() {
    std::process::exit(0);
}

#[tauri::command]
fn reveal_path(path: String) -> bool {
    let mut cmd = std::process::Command::new("explorer.exe");
    let target = if std::path::Path::new(&path).is_dir() {
        path.clone()
    } else {
        std::path::Path::new(&path)
            .parent()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or(path.clone())
    };
    cmd.arg(target);
    win::hide_console(&mut cmd);
    cmd.spawn().is_ok()
}

#[tauri::command]
fn open_url(url: String) -> bool {
    let mut cmd = std::process::Command::new("cmd.exe");
    cmd.args(["/C", "start", "", &url]);
    win::hide_console(&mut cmd);
    cmd.spawn().is_ok()
}

#[tauri::command]
fn verify_app(state: State<AppState>, id: String) -> Result<VerifyResult, String> {
    let app = state.find_for_verify(&id).ok_or("app not found")?;
    let key_present = registry::key_exists(&app.hive, &app.key_path);
    let install_dir_present = app
        .install_location
        .as_ref()
        .map(|p| std::path::Path::new(p).exists())
        .unwrap_or(false);
    let processes: Vec<model::ProcHit> = app
        .install_location
        .as_ref()
        .map(|loc| {
            crate::win::processes_under(std::path::Path::new(loc))
                .into_iter()
                .map(|(pid, image)| model::ProcHit {
                    pid,
                    name: image
                        .file_name()
                        .map(|s| s.to_string_lossy().to_string())
                        .unwrap_or_default(),
                    path: image.to_string_lossy().to_string(),
                })
                .collect()
        })
        .unwrap_or_default();
    let mut residue = Vec::new();
    if key_present {
        residue.push(format!("{}\\{}", app.hive, app.key_path));
    }
    if let Some(loc) = &app.install_location {
        if install_dir_present {
            residue.push(loc.clone());
        }
    }
    Ok(VerifyResult {
        key_present,
        install_dir_present,
        residue,
        processes,
    })
}

/// Uninstall entries pointing at a program that no longer exists on disk.
#[tauri::command]
fn list_ghosts() -> Vec<GhostEntry> {
    registry::ghosts()
}

#[tauri::command]
fn remove_ghost(state: State<AppState>, hive: String, key_path: String, arch: String) -> bool {
    let ok = registry::delete_raw_key(&hive, &key_path, &arch).is_ok();
    if ok {
        let fresh = registry::enumerate();
        if let Ok(mut apps) = state.apps.lock() {
            *apps = fresh;
        }
    }
    ok
}

fn csv_escape(s: &str) -> String {
    if s.contains(',') || s.contains('"') || s.contains('\n') || s.contains('\r') {
        format!("\"{}\"", s.replace('"', "\"\""))
    } else {
        s.to_string()
    }
}

fn format_apps_csv(apps: &[AppEntry]) -> String {
    let mut out = String::from("\u{FEFF}Name,Version,Publisher,Scope,Arch,InstallDate,EstimatedSizeKB,InstallLocation,RegistryKey\r\n");
    for a in apps {
        let row = [
            csv_escape(&a.name),
            csv_escape(a.version.as_deref().unwrap_or("")),
            csv_escape(a.publisher.as_deref().unwrap_or("")),
            csv_escape(&a.scope),
            csv_escape(&a.arch),
            csv_escape(a.install_date.as_deref().unwrap_or("")),
            a.estimated_size_kb.map(|n| n.to_string()).unwrap_or_default(),
            csv_escape(a.install_location.as_deref().unwrap_or("")),
            csv_escape(&format!("{}\\{}", a.hive, a.key_path)),
        ];
        out.push_str(&row.join(","));
        out.push_str("\r\n");
    }
    out
}

/// Export the installed applications inventory to a CSV file on the Desktop.
#[tauri::command]
fn export_apps_csv(state: State<AppState>) -> Result<String, String> {
    let apps = {
        let mut guard = state.apps.lock().unwrap();
        if guard.is_empty() {
            *guard = registry::enumerate();
        }
        guard.clone()
    };
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S").to_string();
    let mut dir = std::env::var("USERPROFILE")
        .map(|p| std::path::PathBuf::from(p).join("Desktop"))
        .unwrap_or_else(|_| std::env::temp_dir());
    if !dir.exists() {
        dir = std::env::temp_dir();
    }
    let path = dir.join(format!("AbuUninstaller-Apps-{}.csv", stamp));
    std::fs::write(&path, format_apps_csv(&apps)).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().to_string())
}

/// Open Registry Editor directly to the given hive and key path.
#[tauri::command]
fn open_regedit(hive: String, key_path: String) -> Result<bool, String> {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;
    let root_name = match hive.to_uppercase().as_str() {
        "HKLM" | "HKEY_LOCAL_MACHINE" => "HKEY_LOCAL_MACHINE",
        "HKCU" | "HKEY_CURRENT_USER" => "HKEY_CURRENT_USER",
        _ => return Err("unsupported registry hive".into()),
    };
    let normalized = key_path.replace('/', "\\").trim_start_matches('\\').to_string();
    let full = format!("Computer\\{}\\{}", root_name, normalized);
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    if let Ok((key, _)) = hkcu.create_subkey(r"Software\Microsoft\Windows\CurrentVersion\Applets\Regedit") {
        let _ = key.set_value("LastKey", &full);
    }
    let mut cmd = std::process::Command::new("regedit.exe");
    cmd.arg("-m");
    cmd.spawn().map_err(|e| e.to_string())?;
    Ok(true)
}

/// Windows Startup Manager commands.
#[tauri::command]
fn list_startup() -> Vec<startup::StartupEntry> {
    startup::list()
}

#[tauri::command]
fn toggle_startup(
    kind: String,
    scope: String,
    arch: String,
    name: String,
    enabled: bool,
) -> Result<(), String> {
    crate::boot::log(&format!("toggle_startup {kind} {scope} {name} enabled={enabled}"));
    startup::set_enabled(&kind, &scope, &arch, &name, enabled)
}

#[tauri::command]
fn remove_startup(
    kind: String,
    hive: String,
    key_path: String,
    arch: String,
    name: String,
) -> Result<(), String> {
    crate::boot::log(&format!("remove_startup {kind} {hive}\\{key_path} {name}"));
    startup::remove(&kind, &hive, &key_path, &arch, &name)
}

/// Write a removal log next to the user, so there is a record of what was removed.
#[tauri::command]
fn export_report(app_name: String, text: String) -> Result<String, String> {
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S").to_string();
    let safe: String = app_name
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let mut dir = std::env::var("USERPROFILE")
        .map(|p| std::path::PathBuf::from(p).join("Desktop"))
        .unwrap_or_else(|_| std::env::temp_dir());
    if !dir.exists() {
        dir = std::env::temp_dir();
    }
    let path = dir.join(format!("AbuUninstaller-{}-{}.log", safe, stamp));
    std::fs::write(&path, text).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().to_string())
}

/// Live process table for the Process Manager tab.
#[tauri::command]
fn list_processes() -> Vec<crate::procs::ProcInfo> {
    crate::procs::list()
}

#[tauri::command]
fn kill_process(pid: u32, tree: bool) -> Result<Vec<u32>, String> {
    crate::procs::kill(pid, tree)
}

#[tauri::command]
fn suspend_process(pid: u32, on: bool) -> Result<(), String> {
    crate::procs::suspend(pid, on)
}

// ------------------------------------------------------- services + utility

#[tauri::command]
fn list_services() -> Result<Vec<svcman::ServiceInfo>, String> {
    svcman::list()
}

#[tauri::command]
fn set_service(name: String, action: String) -> Result<String, String> {
    crate::boot::log(&format!("set_service {name} {action}"));
    if !win::is_elevated() {
        return Err("administrator rights are required to change services".into());
    }
    svcman::set_action(&name, &action)
}

#[tauri::command]
fn service_presets() -> Vec<svcman::Preset> {
    svcman::presets()
}

/// Applies a utility preset, streaming one "svc:progress" event per service so
/// the console fills in as the changes land instead of after the fact.
#[tauri::command]
async fn apply_service_preset(
    window: tauri::Window,
    id: String,
    dry_run: bool,
) -> Result<Vec<svcman::ItemResult>, String> {
    crate::boot::log(&format!("apply_service_preset {id} dry_run={dry_run}"));
    if !dry_run && !win::is_elevated() {
        return Err("administrator rights are required to change service startup".into());
    }
    let emit = |item: &svcman::ItemResult| {
        let _ = window.emit("svc:progress", item.clone());
    };
    let mut cb = emit;
    svcman::apply(&id, dry_run, &mut cb)
}

#[tauri::command]
fn refresh_shell() {
    crate::win::refresh_shell();
}

// -------------------------------------------------- tweaks, cleaner, ram, appx

#[tauri::command]
async fn list_tweaks() -> Result<Vec<tweaks::TweakInfo>, String> {
    tauri::async_runtime::spawn_blocking(tweaks::list)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn apply_tweak(id: String, revert: bool, dry_run: bool) -> Result<tweaks::TweakResult, String> {
    crate::boot::log(&format!("apply_tweak {id} revert={revert} dry_run={dry_run}"));
    tauri::async_runtime::spawn_blocking(move || tweaks::apply_one(&id, revert, dry_run))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn apply_tweak_batch(
    ids: Vec<String>,
    revert: bool,
    dry_run: bool,
) -> Result<Vec<tweaks::TweakResult>, String> {
    crate::boot::log(&format!(
        "apply_tweak_batch count={} revert={revert} dry_run={dry_run}",
        ids.len()
    ));
    tauri::async_runtime::spawn_blocking(move || tweaks::apply_batch(&ids, revert, dry_run))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn scan_cleaner() -> Result<Vec<cleaner::CleanTarget>, String> {
    tauri::async_runtime::spawn_blocking(cleaner::scan)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn run_cleaner(ids: Vec<String>, dry_run: bool) -> Result<cleaner::CleanReport, String> {
    crate::boot::log(&format!("run_cleaner count={} dry_run={dry_run}", ids.len()));
    tauri::async_runtime::spawn_blocking(move || cleaner::clean(&ids, dry_run))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn memory_status() -> cleaner::MemoryInfo {
    cleaner::memory_status()
}

#[tauri::command]
async fn trim_ram() -> Result<cleaner::RamTrimReport, String> {
    crate::boot::log("trim_ram");
    tauri::async_runtime::spawn_blocking(cleaner::trim_ram)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn compact_os_status() -> Result<cleaner::CompactOsInfo, String> {
    tauri::async_runtime::spawn_blocking(cleaner::compact_os_status)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn run_quick_action(id: String) -> Result<cleaner::QuickActionResult, String> {
    crate::boot::log(&format!("run_quick_action {id}"));
    tauri::async_runtime::spawn_blocking(move || cleaner::run_quick_action(&id))
        .await
        .map_err(|e| e.to_string())
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct AppxRemoveReq {
    name: String,
    full_name: String,
}

#[tauri::command]
async fn list_appx() -> Result<Vec<appx::AppxEntry>, String> {
    tauri::async_runtime::spawn_blocking(appx::list)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn remove_appx(
    packages: Vec<AppxRemoveReq>,
    deprovision: bool,
    dry_run: bool,
) -> Result<Vec<appx::AppxRemoveResult>, String> {
    crate::boot::log(&format!(
        "remove_appx count={} deprovision={deprovision} dry_run={dry_run}",
        packages.len()
    ));
    let pairs: Vec<(String, String)> = packages
        .into_iter()
        .map(|p| (p.name, p.full_name))
        .collect();
    tauri::async_runtime::spawn_blocking(move || appx::remove_batch(&pairs, deprovision, dry_run))
        .await
        .map_err(|e| e.to_string())
}

/// 128x128 RGBA icon, raw bytes so no image decoder is needed at runtime.
const ICON_128: &[u8] = include_bytes!("../icons/icon-128.rgba");

fn build_window(handle: &tauri::AppHandle, setup: bool) -> tauri::Result<tauri::WebviewWindow> {
    use tauri::{WebviewUrl, WebviewWindowBuilder};
    let page = if setup { "install.html" } else { "index.html" };
    let title = if setup { "Abu Uninstaller Setup" } else { "Abu Uninstaller" };
    let (w, h, min_w, min_h) = if setup {
        (960.0, 700.0, 900.0, 660.0)
    } else {
        (1320.0, 860.0, 1020.0, 620.0)
    };
    let win = WebviewWindowBuilder::new(handle, "main", WebviewUrl::App(page.into()))
        .title(title)
        .inner_size(w, h)
        .min_inner_size(min_w, min_h)
        .center()
        .decorations(false)
        .resizable(true)
        .theme(Some(tauri::Theme::Dark))
        .background_color(tauri::window::Color(5, 7, 11, 255))
        .visible(false)
        .data_directory(webview_dir())
        .on_page_load(|_wv, payload| {
            crate::boot::log(&format!("page load: {:?} {}", payload.event(), payload.url()));
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
                if let Some(dir) = PROFILE_DIR.get() {
                    let _ = std::fs::write(profile_marker(dir), b"ok");
                }
            }
        })
        .initialization_script(
            r#"window.addEventListener("error", function (e) {
                try { window.__TAURI__.core.invoke("log_js", { msg: "ERROR " + e.message + " @ " + e.filename + ":" + e.lineno }); } catch (x) {}
            });
            window.addEventListener("unhandledrejection", function (e) {
                try { window.__TAURI__.core.invoke("log_js", { msg: "REJECT " + (e.reason && e.reason.message ? e.reason.message : e.reason) }); } catch (x) {}
            });
"#
        )
        .additional_browser_args(
            "--no-sandbox --disable-gpu --disable-features=msEdgeSidebarV2,msWebOOUI --no-first-run --disable-dev-shm-usage",
        )
        .build()?;
    // .icon() on the builder returns Result and would break the fluent chain,
    // so the window icon is applied once the window exists.
    let _ = win.set_icon(Image::new_owned(ICON_128.to_vec(), 128, 128));
    Ok(win)
}

/// WebView2 needs a writable user-data folder. Prefer the normal per-user
/// location, but fall back to anywhere we can actually write when the
/// profile directory is locked down (restricted tokens, roaming profiles).
fn webview_dir() -> std::path::PathBuf {
    if let Ok(dir) = std::env::var("ABU_WEBVIEW_DIR") {
        if !dir.is_empty() {
            return std::path::PathBuf::from(dir);
        }
    }
    let mut options: Vec<std::path::PathBuf> = Vec::new();
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        options.push(std::path::Path::new(&local).join("io.abu.uninstaller"));
    }
    if let Ok(dir) = std::env::var("USERPROFILE") {
        options.push(std::path::Path::new(&dir).join(".abu").join("webview"));
    }
    options.push(std::env::temp_dir().join("abu-webview"));
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            options.push(parent.join("webview-data"));
        }
    }
    for candidate in options {
        if std::fs::create_dir_all(&candidate).is_err() {
            continue;
        }
        if !prepare_profile(&candidate) {
            boot::log(&format!("webview dir locked, skipping: {:?}", candidate));
            continue;
        }
        boot::log(&format!("webview dir: {:?}", candidate));
        let _ = PROFILE_DIR.set(candidate.clone());
        return candidate;
    }
    boot::log("webview dir: none writable");
    std::path::PathBuf::new()
}

/// Where the "this profile loaded a page successfully" marker lives.
fn profile_marker(candidate: &std::path::Path) -> std::path::PathBuf {
    candidate.join(".abu-profile-ok")
}

/// The user-data dir chosen for this run, so the page-load hook can mark it healthy.
static PROFILE_DIR: std::sync::OnceLock<std::path::PathBuf> = std::sync::OnceLock::new();

/// Makes sure the candidate profile is one WebView2 can actually start in.
///
/// A profile that never finished loading a page is treated as broken and
/// wiped: a half-initialised profile (crash mid-write, or a build that handed
/// `...\\io.abu.uninstaller\\EBWebView` to WebView2 as the data directory,
/// which doubles it into `EBWebView\\EBWebView`) leaves the webview coming up
/// without ever navigating - a black rectangle with no page load. Health is
/// proven by a marker file written on the first successful page load and cleared
/// at every start, so a crash before that point self-heals on the next launch.
/// Healthy profiles are reused, which keeps startup fast. If the wipe fails a
/// live WebView2 still owns the folder and the caller tries the next candidate.
fn prepare_profile(candidate: &std::path::Path) -> bool {
    let profile = candidate.join("EBWebView");
    let marker = profile_marker(candidate);
    if profile.exists() {
        if marker.exists() {
            // Loaded fine last time: reuse it, but clear the marker so this run
            // has to prove itself too.
            let _ = std::fs::remove_file(&marker);
        } else {
            // Present but never proven: stale or half-built, start over.
            if std::fs::remove_dir_all(&profile).is_err() {
                return false;
            }
            let _ = std::fs::remove_file(&marker);
        }
    }
    true
}

fn main() {
    boot::install_panic_hook();
    update::cleanup_old_binary();

    // Headless mode must be checked before any Tauri/WebView work: it never
    // needs a window, and it has to work on machines without WebView2.
    let argv: Vec<String> = std::env::args().skip(1).collect();
    if let Some(pos) = argv.iter().position(|a| a == "--cli") {
        let rest = argv[pos + 1..].to_vec();
        // In a release build this is a GUI subsystem binary with no console of
        // its own; borrow the parent's so `AbuUninstaller --cli ...` prints normally.
        win::attach_parent_console();
        std::process::exit(cli::run(&rest));
    }

    let has = |flag: &str| argv.iter().any(|a| a == flag);
    let value_of = |flag: &str| -> Option<String> {
        argv.iter()
            .position(|a| a == flag)
            .and_then(|i| argv.get(i + 1))
            .cloned()
    };

    // Same binary, three jobs: the app itself, the setup program and the
    // uninstaller. A file named *setup*.exe counts as setup, so the distributed
    // installer is just this executable under another name.
    let stem = std::env::current_exe()
        .ok()
        .and_then(|p| p.file_stem().map(|s| s.to_string_lossy().to_lowercase()))
        .unwrap_or_default();
    let picked = if has("--uninstall") {
        Mode::Uninstall
    } else if has("--install") || stem.contains("setup") {
        Mode::Install
    } else {
        Mode::App
    };
    let _ = MODE.set(picked);
    let scope_arg = value_of("--scope").unwrap_or_default();
    boot::log(&format!("mode: {} scope-arg: {:?}", mode_name(), scope_arg));

    // Unattended install/removal: no window, the exit code is the answer.
    if has("--silent") && picked != Mode::App {
        win::attach_parent_console();
        let code = install::run_silent(mode_name(), &scope_arg);
        if code == 0 && picked == Mode::Install && has("--relaunch") {
            let sc = install::Scope::parse(&scope_arg, win::is_elevated());
            let _ = install::launch_installed(sc);
        }
        std::process::exit(code);
    }

    // Everything this program does - deleting program folders, writing HKLM,
    // stopping services - needs an elevated token, so ask for one up front
    // instead of failing halfway through a removal. `--no-elevate` keeps the
    // current rights (useful for a per-user install or for debugging), and the
    // `--elevated` marker stops a parent/child loop if consent is refused.
    if !has("--no-elevate") && !has("--elevated") && !win::is_elevated() {
        if win::relaunch_elevated_with(&argv) {
            boot::log("elevation: relaunched elevated, closing this copy");
            std::process::exit(0);
        }
        boot::log("elevation: refused or unavailable, continuing as the current user");
    }

    boot::log("== start ==");
    boot::log(&format!("exe: {:?}", std::env::current_exe()));
    boot::log(&format!("cwd: {:?}", std::env::current_dir()));
    boot::log(&format!(
        "env LOCALAPPDATA={:?} TEMP={:?} USERPROFILE={:?} vars={}",
        std::env::var("LOCALAPPDATA").ok(),
        std::env::var("TEMP").ok(),
        std::env::var("USERPROFILE").ok(),
        std::env::vars().count()
    ));
    tauri::Builder::default()
        .manage(AppState {
            apps: Mutex::new(Vec::new()),
            last_removed: Mutex::new(None),
        })
        .setup(|app| {
            boot::log("setup: entered");
            match build_window(app.handle(), mode() != Mode::App) {
                Ok(win) => {
                    boot::log("setup: window created");
                    match win.show() {
                        Ok(_) => boot::log("setup: shown"),
                        Err(e) => boot::log(&format!("setup: show err {e}")),
                    }
                    let _ = win.set_focus();
                }
                Err(e) => boot::log(&format!("setup: BUILD ERR {e}")),
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            update::check_for_updates,
            update::install_update,
            update::open_update_download,
            list_apps,
            refresh_apps,
            app_icons,
            path_icons,
            scan_app,
            run_removal,
            log_js,
            sys_info,
            elevate,
            reveal_path,
            open_url,
            open_regedit,
            verify_app,
            list_ghosts,
            remove_ghost,
            export_report,
            export_apps_csv,
            list_startup,
            toggle_startup,
            remove_startup,
            list_processes,
            kill_process,
            suspend_process,
            refresh_shell,
            list_services,
            set_service,
            service_presets,
            apply_service_preset,
            list_tweaks,
            apply_tweak,
            apply_tweak_batch,
            scan_cleaner,
            run_cleaner,
            memory_status,
            trim_ram,
            compact_os_status,
            run_quick_action,
            list_appx,
            remove_appx,
            app_mode,
            install_plan,
            install_run,
            install_launch,
            install_close
        ])
        .build(tauri::generate_context!())
        .map(|app| {
            boot::log("build: ok");
            // Logging every event floods the file (MainEventsCleared fires constantly),
            // so only note the milestones that prove the window really came up.
            let mut focused_once = false;
            app.run(move |_h, ev| match ev {
                tauri::RunEvent::Ready => boot::log("event: Ready"),
                tauri::RunEvent::WindowEvent { event: tauri::WindowEvent::Focused(true), .. }
                    if !focused_once => {
                        focused_once = true;
                        boot::log("event: focused");
                    }
                _ => {}
            });
            boot::log("run: returned");
        })
        .unwrap_or_else(|e| boot::log(&format!("build err: {e}")));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_app(id: &str, name: &str) -> AppEntry {
        AppEntry {
            id: id.into(),
            name: name.into(),
            version: Some("1.0".into()),
            publisher: Some("Acme, \"Inc\"".into()),
            install_location: Some(r"C:\Apps\Demo".into()),
            uninstall_string: None,
            quiet_uninstall_string: None,
            display_icon: None,
            estimated_size_kb: Some(2048),
            install_date: Some("2026-12-03".into()),
            hive: "HKCU".into(),
            key_name: "Demo".into(),
            key_path: r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\Demo".into(),
            scope: "user".into(),
            arch: "x64".into(),
            system_component: false,
            is_msi: false,
            product_code: None,
        }
    }

    #[test]
    fn find_for_verify_falls_back_to_last_removed() {
        let app = sample_app("HKCU-x64-Demo", "Demo App");
        let state = AppState {
            apps: Mutex::new(Vec::new()),
            last_removed: Mutex::new(Some(app.clone())),
        };
        let found = state.find_for_verify("HKCU-x64-Demo");
        assert!(found.is_some());
        assert_eq!(found.unwrap().name, "Demo App");
        assert!(state.find_for_verify("other-id").is_none());
    }

    #[test]
    fn csv_export_escapes_commas_and_quotes() {
        let csv = format_apps_csv(&[sample_app("id1", "Demo, App")]);
        assert!(csv.starts_with('\u{FEFF}'));
        assert!(csv.contains("\"Demo, App\",1.0,\"Acme, \"\"Inc\"\"\",user,x64,2026-12-03,2048,"));
    }
}