//! Installer / uninstaller for Abu Uninstaller itself.
//!
//! Machine scope writes into %ProgramFiles% and registers the program under
//! HKLM (needs administrator rights). User scope writes into
//! %LOCALAPPDATA%\Programs and registers under HKCU, so the app can also be
//! installed by someone without elevation. `Scope::parse(.., elevated)` picks
//! machine when the process is elevated and user otherwise - that is what the
//! setup window shows by default.
#![allow(dead_code)]

use std::path::{Path, PathBuf};

use serde::Serialize;
use winreg::enums::*;
use winreg::RegKey;

pub const APP_NAME: &str = "Abu Uninstaller";
pub const APP_VERSION: &str = "2.2.0";
pub const EXE_NAME: &str = "AbuUninstaller.exe";
pub const KEY_NAME: &str = "AbuUninstaller";

const UNINSTALL_ROOT: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall";
const START_MENU: &str = r"Microsoft\Windows\Start Menu\Programs";

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Scope {
    Machine,
    User,
}

impl Scope {
    pub fn parse(s: &str, elevated: bool) -> Scope {
        match s {
            "machine" => Scope::Machine,
            "user" => Scope::User,
            _ => {
                if elevated {
                    Scope::Machine
                } else {
                    Scope::User
                }
            }
        }
    }

    pub fn key(self) -> &'static str {
        match self {
            Scope::Machine => "machine",
            Scope::User => "user",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Scope::Machine => "ALL USERS",
            Scope::User => "THIS USER",
        }
    }

    fn root(self) -> RegKey {
        match self {
            Scope::Machine => RegKey::predef(HKEY_LOCAL_MACHINE),
            Scope::User => RegKey::predef(HKEY_CURRENT_USER),
        }
    }
}

fn hive_name(scope: Scope) -> &'static str {
    match scope {
        Scope::Machine => "HKLM",
        Scope::User => "HKCU",
    }
}

fn env_path(var: &str) -> Option<PathBuf> {
    std::env::var_os(var)
        .map(PathBuf::from)
        .filter(|p| !p.as_os_str().is_empty())
}

pub fn install_dir(scope: Scope) -> PathBuf {
    match scope {
        Scope::Machine => env_path("ProgramFiles")
            .or_else(|| env_path("ProgramW6432"))
            .unwrap_or_else(|| PathBuf::from("C:\\Program Files"))
            .join(APP_NAME),
        Scope::User => env_path("LOCALAPPDATA")
            .or_else(|| env_path("USERPROFILE").map(|p| p.join("AppData").join("Local")))
            .unwrap_or_else(std::env::temp_dir)
            .join("Programs")
            .join(APP_NAME),
    }
}

pub fn target_exe(scope: Scope) -> PathBuf {
    install_dir(scope).join(EXE_NAME)
}

pub fn registry_key(_scope: Scope) -> String {
    format!("{}\\{}", UNINSTALL_ROOT, KEY_NAME)
}

pub fn start_menu_lnk(scope: Scope) -> Option<PathBuf> {
    let base = match scope {
        Scope::Machine => env_path("ProgramData")?,
        Scope::User => env_path("APPDATA")?,
    };
    Some(base.join(START_MENU).join(format!("{}.lnk", APP_NAME)))
}

pub fn desktop_lnk(scope: Scope) -> Option<PathBuf> {
    let base = match scope {
        Scope::Machine => env_path("PUBLIC")?,
        Scope::User => env_path("USERPROFILE")?,
    };
    Some(base.join("Desktop").join(format!("{}.lnk", APP_NAME)))
}

pub fn is_installed(scope: Scope) -> bool {
    target_exe(scope).exists()
}

/// The scope that is actually installed, if any (machine wins over user).
pub fn installed_scope() -> Option<Scope> {
    if is_installed(Scope::Machine) {
        Some(Scope::Machine)
    } else if is_installed(Scope::User) {
        Some(Scope::User)
    } else {
        None
    }
}

fn same_file(a: &Path, b: &Path) -> bool {
    match (a.canonicalize(), b.canonicalize()) {
        (Ok(x), Ok(y)) => x.to_string_lossy().to_lowercase() == y.to_string_lossy().to_lowercase(),
        _ => false,
    }
}

fn under(dir: &Path, path: &Path) -> bool {
    let d = dir.to_string_lossy().to_lowercase();
    let p = path.to_string_lossy().to_lowercase();
    !d.is_empty() && p.starts_with(&d)
}

// ---------------------------------------------------------------- reports

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Step {
    pub label: String,
    pub status: String,
    pub detail: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub ok: bool,
    pub mode: String,
    pub scope: String,
    pub exe_path: String,
    pub steps: Vec<Step>,
    pub error: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    pub mode: String,
    pub app_name: String,
    pub version: String,
    pub scope: String,
    pub scope_label: String,
    pub install_dir: String,
    pub exe_path: String,
    pub source_exe: String,
    pub installed: bool,
    pub installed_scope: Option<String>,
    pub elevated: bool,
    pub shortcuts: Vec<String>,
    pub registry_key: String,
    pub size_bytes: u64,
    pub free_bytes: u64,
    pub user: String,
    pub host: String,
}

fn ok_step(label: &str, detail: impl Into<String>) -> Step {
    Step { label: label.to_string(), status: "ok".to_string(), detail: detail.into() }
}

fn fail_step(label: &str, detail: impl Into<String>) -> Step {
    Step { label: label.to_string(), status: "fail".to_string(), detail: detail.into() }
}

fn skip_step(label: &str, detail: impl Into<String>) -> Step {
    Step { label: label.to_string(), status: "skip".to_string(), detail: detail.into() }
}

fn report(mode: &str, scope: Scope, steps: Vec<Step>) -> Report {
    let ok = !steps.iter().any(|s| s.status == "fail");
    let error = steps.iter().find(|s| s.status == "fail").map(|s| s.detail.clone());
    Report {
        ok,
        mode: mode.to_string(),
        scope: scope.key().to_string(),
        exe_path: target_exe(scope).to_string_lossy().to_string(),
        steps,
        error,
    }
}

pub fn plan(mode: &str, scope_arg: &str) -> Plan {
    let elevated = crate::win::is_elevated();
    let scope = Scope::parse(scope_arg, elevated);
    let dir = install_dir(scope);
    let exe = target_exe(scope);
    let mut shortcuts = Vec::new();
    if let Some(p) = start_menu_lnk(scope) {
        shortcuts.push(p.to_string_lossy().to_string());
    }
    if let Some(p) = desktop_lnk(scope) {
        shortcuts.push(p.to_string_lossy().to_string());
    }
    let size = std::fs::metadata(&exe).map(|m| m.len()).unwrap_or(0);
    Plan {
        mode: mode.to_string(),
        app_name: APP_NAME.to_string(),
        version: APP_VERSION.to_string(),
        scope: scope.key().to_string(),
        scope_label: scope.label().to_string(),
        install_dir: dir.to_string_lossy().to_string(),
        exe_path: exe.to_string_lossy().to_string(),
        source_exe: std::env::current_exe()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default(),
        installed: is_installed(scope),
        installed_scope: installed_scope().map(|s| s.key().to_string()),
        elevated,
        shortcuts,
        registry_key: format!("{}\\{}", hive_name(scope), registry_key(scope)),
        size_bytes: size,
        free_bytes: crate::scanner::free_bytes(),
        user: std::env::var("USERNAME").unwrap_or_else(|_| "operator".into()),
        host: std::env::var("COMPUTERNAME").unwrap_or_else(|_| "localhost".into()),
    }
}
// ---------------------------------------------------------------- shortcuts

/// Write a .lnk with the shell COM object, so the shortcut carries a real
/// target, working directory and icon rather than a hand-rolled binary blob.
fn create_shortcut(lnk: &Path, target: &Path, args: &str, desc: &str) -> Result<(), String> {
    use windows::core::{Interface, PCWSTR};
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, IPersistFile, CLSCTX_INPROC_SERVER,
        COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::UI::Shell::{IShellLinkW, ShellLink};

    if let Some(parent) = lnk.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("mkdir {}: {e}", parent.display()))?;
    }
    let _ = std::fs::remove_file(lnk);

    let w_lnk = crate::win::wide(lnk.as_os_str());
    let w_target = crate::win::wide(target.as_os_str());
    let w_args = crate::win::wide(std::ffi::OsStr::new(args));
    let w_desc = crate::win::wide(std::ffi::OsStr::new(desc));
    let work = target.parent().map(|p| p.to_path_buf()).unwrap_or_default();
    let w_work = crate::win::wide(work.as_os_str());

    unsafe {
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        let link: IShellLinkW =
            CoCreateInstance::<Option<&windows::core::IUnknown>, IShellLinkW>(
                &ShellLink,
                None,
                CLSCTX_INPROC_SERVER,
            )
            .map_err(|e| format!("shell link unavailable: {e}"))?;
        link.SetPath(PCWSTR(w_target.as_ptr()))
            .map_err(|e| format!("SetPath: {e}"))?;
        if !args.is_empty() {
            link.SetArguments(PCWSTR(w_args.as_ptr()))
                .map_err(|e| format!("SetArguments: {e}"))?;
        }
        link.SetWorkingDirectory(PCWSTR(w_work.as_ptr()))
            .map_err(|e| format!("SetWorkingDirectory: {e}"))?;
        link.SetDescription(PCWSTR(w_desc.as_ptr()))
            .map_err(|e| format!("SetDescription: {e}"))?;
        link.SetIconLocation(PCWSTR(w_target.as_ptr()), 0)
            .map_err(|e| format!("SetIconLocation: {e}"))?;
        let file: IPersistFile = link.cast().map_err(|e| format!("IPersistFile: {e}"))?;
        file.Save(PCWSTR(w_lnk.as_ptr()), true)
            .map_err(|e| format!("Save: {e}"))?;
    }
    Ok(())
}

// ---------------------------------------------------------------- registry

/// The Apps & Features entry: exactly what Settings > Apps shows, and
/// UninstallString is what its Remove button runs.
fn write_uninstall_entry(scope: Scope, dest: &Path, size: u64) -> Result<(), String> {
    let path = registry_key(scope);
    let (key, _) = scope
        .root()
        .create_subkey(&path)
        .map_err(|e| format!("create {}\\{}: {e}", hive_name(scope), path))?;

    let exe = dest.to_string_lossy().to_string();
    let dir = install_dir(scope).to_string_lossy().to_string();
    let uninstall = format!("\"{}\" --uninstall", exe);
    let quiet = format!("\"{}\" --uninstall --silent", exe);
    let stamp = chrono::Local::now().format("%Y%m%d").to_string();
    let kb = (size / 1024) as u32;

    key.set_value("DisplayName", &APP_NAME)
        .map_err(|e| format!("DisplayName: {e}"))?;
    key.set_value("DisplayVersion", &APP_VERSION)
        .map_err(|e| format!("DisplayVersion: {e}"))?;
    key.set_value("Publisher", &"Abu")
        .map_err(|e| format!("Publisher: {e}"))?;
    key.set_value("DisplayIcon", &exe)
        .map_err(|e| format!("DisplayIcon: {e}"))?;
    key.set_value("InstallLocation", &dir)
        .map_err(|e| format!("InstallLocation: {e}"))?;
    key.set_value("UninstallString", &uninstall)
        .map_err(|e| format!("UninstallString: {e}"))?;
    key.set_value("QuietUninstallString", &quiet)
        .map_err(|e| format!("QuietUninstallString: {e}"))?;
    key.set_value("InstallDate", &stamp)
        .map_err(|e| format!("InstallDate: {e}"))?;
    key.set_value("EstimatedSize", &kb)
        .map_err(|e| format!("EstimatedSize: {e}"))?;
    key.set_value("NoModify", &1u32)
        .map_err(|e| format!("NoModify: {e}"))?;
    key.set_value("NoRepair", &1u32)
        .map_err(|e| format!("NoRepair: {e}"))?;
    key.set_value("Comments", &"Removes installed programs root and branch")
        .map_err(|e| format!("Comments: {e}"))?;
    Ok(())
}

// ---------------------------------------------------------------- install

pub fn install(scope: Scope) -> Report {
    let mut steps: Vec<Step> = Vec::new();
    let dir = install_dir(scope);
    let dest = target_exe(scope);
    let src = std::env::current_exe().unwrap_or_default();

    match std::fs::create_dir_all(&dir) {
        Ok(_) => steps.push(ok_step("CREATE INSTALL DIRECTORY", dir.to_string_lossy().to_string())),
        Err(e) => {
            steps.push(fail_step(
                "CREATE INSTALL DIRECTORY",
                format!("{} - {e}", dir.display()),
            ));
            return report("install", scope, steps);
        }
    }

    if same_file(&src, &dest) {
        steps.push(skip_step(
            "COPY BINARY",
            "already running from the install directory",
        ));
    } else {
        // If an older copy of AbuUninstaller.exe is still running, Windows locks
        // direct overwrite (os error 32) but allows renaming the running image
        // aside to *.exe.old before copying the new binary into place.
        let old_dest = dest.with_extension("exe.old");
        let _ = std::fs::remove_file(&old_dest);
        let copy_res = std::fs::copy(&src, &dest).or_else(|first_err| {
            if dest.exists() && std::fs::rename(&dest, &old_dest).is_ok() {
                match std::fs::copy(&src, &dest) {
                    Ok(n) => Ok(n),
                    Err(e) => {
                        let _ = std::fs::rename(&old_dest, &dest);
                        Err(e)
                    }
                }
            } else {
                Err(first_err)
            }
        });
        match copy_res {
            Ok(n) => steps.push(ok_step(
                "COPY BINARY",
                format!("{} ({n} bytes)", dest.display()),
            )),
            Err(e) => {
                steps.push(fail_step(
                    "COPY BINARY",
                    format!("{} - {e}", dest.display()),
                ));
                return report("install", scope, steps);
            }
        }
    }

    match start_menu_lnk(scope) {
        Some(lnk) => {
            let desc = "Abu Uninstaller - remove programs root and branch";
            match create_shortcut(&lnk, &dest, "", desc) {
                Ok(_) => steps.push(ok_step("START MENU SHORTCUT", lnk.to_string_lossy().to_string())),
                Err(e) => steps.push(fail_step("START MENU SHORTCUT", format!("{} - {e}", lnk.display()))),
            }
        }
        None => steps.push(skip_step("START MENU SHORTCUT", "no Start Menu folder for this account")),
    }

    match desktop_lnk(scope) {
        Some(lnk) => match create_shortcut(&lnk, &dest, "", "Abu Uninstaller") {
            Ok(_) => steps.push(ok_step("DESKTOP SHORTCUT", lnk.to_string_lossy().to_string())),
            Err(e) => steps.push(fail_step("DESKTOP SHORTCUT", format!("{} - {e}", lnk.display()))),
        },
        None => steps.push(skip_step("DESKTOP SHORTCUT", "no desktop folder for this account")),
    }

    let size = std::fs::metadata(&dest).map(|m| m.len()).unwrap_or(0);
    match write_uninstall_entry(scope, &dest, size) {
        Ok(_) => steps.push(ok_step(
            "APPS & FEATURES ENTRY",
            format!("{}\\{}", hive_name(scope), registry_key(scope)),
        )),
        Err(e) => steps.push(fail_step("APPS & FEATURES ENTRY", e)),
    }

    let exe_ok = dest.exists();
    let key_ok = scope.root().open_subkey(registry_key(scope)).is_ok();
    if exe_ok && key_ok {
        steps.push(ok_step(
            "VERIFY INSTALLATION",
            "binary on disk and listed under Apps & Features",
        ));
    } else {
        steps.push(fail_step(
            "VERIFY INSTALLATION",
            format!("binary={exe_ok} registry={key_ok}"),
        ));
    }

    report("install", scope, steps)
}

// ---------------------------------------------------------------- uninstall

/// The running binary lives inside the folder being deleted, so Windows refuses
/// to remove it while this image is loaded. Hand the job to a detached shell
/// that waits for this process to exit, then deletes the folder.
fn schedule_dir_removal(dir: &Path) {
    use std::os::windows::process::CommandExt;
    let mut cmd = std::process::Command::new("cmd.exe");
    // raw_arg, not args: Rust quotes any argument that contains spaces, and cmd
    // then strips the outer quotes around the whole /C payload, leaving the
    // quoted path inside it mangled ("The filename, directory name, or volume
    // label syntax is incorrect"). Appending the line verbatim keeps the
    // quoting exactly as written here.
    cmd.raw_arg(format!(
        "/C ping -n 3 127.0.0.1 >nul & rmdir /s /q \"{}\"",
        dir.display()
    ));
    crate::win::hide_console(&mut cmd);
    let _ = cmd.spawn();
}

pub fn uninstall(scope: Scope) -> Report {
    let mut steps: Vec<Step> = Vec::new();
    let dir = install_dir(scope);

    for (label, lnk) in [
        ("REMOVE START MENU SHORTCUT", start_menu_lnk(scope)),
        ("REMOVE DESKTOP SHORTCUT", desktop_lnk(scope)),
    ] {
        match lnk {
            Some(p) => {
                if !p.exists() {
                    steps.push(skip_step(label, "not present"));
                } else {
                    match std::fs::remove_file(&p) {
                        Ok(_) => steps.push(ok_step(label, p.to_string_lossy().to_string())),
                        Err(e) => steps.push(fail_step(label, format!("{} - {e}", p.display()))),
                    }
                }
            }
            None => steps.push(skip_step(label, "no shortcut folder for this account")),
        }
    }

    let path = registry_key(scope);
    match scope.root().delete_subkey_all(&path) {
        Ok(_) => steps.push(ok_step(
            "REMOVE APPS & FEATURES ENTRY",
            format!("{}{}", hive_name(scope), path),
        )),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            steps.push(skip_step("REMOVE APPS & FEATURES ENTRY", "not registered"));
        }
        Err(e) => steps.push(fail_step(
            "REMOVE APPS & FEATURES ENTRY",
            format!("{}{} - {e}", hive_name(scope), path),
        )),
    }

    let running_inside = std::env::current_exe()
        .map(|p| under(&dir, &p))
        .unwrap_or(false);
    if !dir.exists() {
        steps.push(skip_step("REMOVE INSTALL DIRECTORY", "already gone"));
    } else if running_inside {
        schedule_dir_removal(&dir);
        steps.push(ok_step(
            "REMOVE INSTALL DIRECTORY",
            format!("{} - queued, deleted as soon as this process exits", dir.display()),
        ));
    } else {
        match std::fs::remove_dir_all(&dir) {
            Ok(_) => steps.push(ok_step("REMOVE INSTALL DIRECTORY", dir.to_string_lossy().to_string())),
            Err(e) => steps.push(fail_step("REMOVE INSTALL DIRECTORY", format!("{} - {e}", dir.display()))),
        }
    }

    report("uninstall", scope, steps)
}

/// Start the installed copy (the setup window LAUNCH button).
pub fn launch_installed(scope: Scope) -> bool {
    let exe = target_exe(scope);
    if !exe.exists() {
        return false;
    }
    std::process::Command::new(&exe).spawn().is_ok()
}

/// `--silent` path: no window, no questions, the exit code says whether it worked.
pub fn run_silent(mode: &str, scope_arg: &str) -> i32 {
    let scope = Scope::parse(scope_arg, crate::win::is_elevated());
    let rep = if mode == "uninstall" {
        uninstall(scope)
    } else {
        install(scope)
    };
    for s in &rep.steps {
        println!("[{:4}] {:<26} {}", s.status.to_uppercase(), s.label, s.detail);
    }
    if rep.ok {
        0
    } else {
        1
    }
}
