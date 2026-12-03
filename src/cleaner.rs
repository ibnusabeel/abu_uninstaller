//! Deep system junk cleaner, live RAM status + working-set trimmer,
//! CompactOS control, and quick Windows maintenance/boost actions.
//!
//! Safety guarantees:
//! - Browser cleaning touches cache directories ONLY (never cookies, logins,
//!   bookmarks, history or extensions).
//! - Locked/in-use files are skipped cleanly and counted rather than failing the run.
//! - Every cleaning target supports dry-run simulation.

use std::path::{Path, PathBuf};
use std::process::Command;

use serde::Serialize;
use walkdir::WalkDir;
use windows::core::PCWSTR;
use windows::Win32::Foundation::CloseHandle;
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::ProcessStatus::EmptyWorkingSet;
use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
use windows::Win32::System::Threading::{
    OpenProcess, PROCESS_QUERY_INFORMATION, PROCESS_SET_QUOTA,
};
use windows::Win32::UI::Shell::{
    SHEmptyRecycleBinW, SHQueryRecycleBinW, SHERB_NOCONFIRMATION, SHERB_NOPROGRESSUI,
    SHERB_NOSOUND, SHQUERYRBINFO,
};

use crate::win;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CleanTarget {
    pub id: String,
    pub category: String,
    pub title: String,
    pub desc: String,
    pub bytes: u64,
    pub files: u64,
    pub needs_admin: bool,
    pub default_checked: bool,
    pub paths: Vec<String>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CleanItemResult {
    pub id: String,
    pub title: String,
    pub ok: bool,
    pub bytes_freed: u64,
    pub files_removed: u64,
    pub skipped: u64,
    pub message: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CleanReport {
    pub total_bytes_freed: u64,
    pub total_files_removed: u64,
    pub total_skipped: u64,
    pub dry_run: bool,
    pub duration_ms: u64,
    pub items: Vec<CleanItemResult>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct MemoryInfo {
    pub total_bytes: u64,
    pub avail_bytes: u64,
    pub used_bytes: u64,
    pub load_pct: u32,
    pub page_total_bytes: u64,
    pub page_avail_bytes: u64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RamTrimReport {
    pub before: MemoryInfo,
    pub after: MemoryInfo,
    pub trimmed_processes: u32,
    pub skipped_processes: u32,
    pub freed_bytes: u64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct QuickActionResult {
    pub id: String,
    pub ok: bool,
    pub message: String,
    pub detail: String,
}

// ------------------------------------------------------------------ path discovery

fn env_path(var: &str) -> Option<PathBuf> {
    std::env::var(var).ok().filter(|s| !s.is_empty()).map(PathBuf::from)
}

fn windir() -> PathBuf {
    env_path("WINDIR").unwrap_or_else(|| PathBuf::from(r"C:\Windows"))
}

fn local_appdata() -> Option<PathBuf> {
    env_path("LOCALAPPDATA")
}

fn program_data() -> PathBuf {
    env_path("ProgramData").unwrap_or_else(|| PathBuf::from(r"C:\ProgramData"))
}

struct TargetSpec {
    id: &'static str,
    category: &'static str,
    title: &'static str,
    desc: &'static str,
    needs_admin: bool,
    default_checked: bool,
    kind: TargetKind,
}

enum TargetKind {
    /// Delete contents inside each listed directory (keep the directory itself).
    DirContents(Vec<PathBuf>),
    /// Delete only files matching one of the lowercase prefixes inside directory.
    FilePrefix(PathBuf, Vec<&'static str>),
    /// Windows Recycle Bin via Shell API.
    RecycleBin,
}

fn browser_cache_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Some(local) = local_appdata() {
        let chromium_roots = [
            local.join(r"Google\Chrome\User Data"),
            local.join(r"Microsoft\Edge\User Data"),
            local.join(r"BraveSoftware\Brave-Browser\User Data"),
            local.join(r"Vivaldi\User Data"),
            local.join(r"Opera Software\Opera Stable"),
            local.join(r"Opera Software\Opera GX Stable"),
        ];
        let cache_subs = [
            r"Cache\Cache_Data",
            "Code Cache",
            "GPUCache",
            "GrShaderCache",
            "ShaderCache",
            r"Service Worker\CacheStorage",
        ];
        for root in chromium_roots {
            if !root.is_dir() {
                continue;
            }
            // Direct cache folders (e.g. Opera or top-level ShaderCache)
            for sub in &cache_subs {
                let p = root.join(sub);
                if p.is_dir() {
                    dirs.push(p);
                }
            }
            // Profile directories (Default, Profile 1, Profile 2, ...)
            if let Ok(rd) = std::fs::read_dir(&root) {
                for ent in rd.flatten() {
                    let name = ent.file_name().to_string_lossy().to_string();
                    if name == "Default" || name.starts_with("Profile ") || name == "Guest Profile" {
                        for sub in &cache_subs {
                            let p = ent.path().join(sub);
                            if p.is_dir() {
                                dirs.push(p);
                            }
                        }
                    }
                }
            }
        }

        // Firefox cache2
        let ff = local.join(r"Mozilla\Firefox\Profiles");
        if let Ok(rd) = std::fs::read_dir(&ff) {
            for ent in rd.flatten() {
                let c = ent.path().join("cache2");
                if c.is_dir() {
                    dirs.push(c);
                }
            }
        }
    }
    dirs
}

fn gpu_cache_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Some(local) = local_appdata() {
        for rel in [
            r"NVIDIA\DXCache",
            r"NVIDIA\GLCache",
            r"NVIDIA Corporation\NV_Cache",
            r"AMD\DxCache",
            r"AMD\GLCache",
            r"Intel\ShaderCache",
        ] {
            let p = local.join(rel);
            if p.is_dir() {
                dirs.push(p);
            }
        }
    }
    dirs
}

fn build_specs() -> Vec<TargetSpec> {
    let win = windir();
    let local = local_appdata();
    let pdata = program_data();

    let mut user_temp = Vec::new();
    let t = std::env::temp_dir();
    if t.is_dir() {
        user_temp.push(t);
    }

    let mut dx_cache = Vec::new();
    if let Some(ref l) = local {
        dx_cache.push(l.join("D3DSCache"));
    }

    let mut crash_dirs = vec![
        pdata.join(r"Microsoft\Windows\WER\ReportArchive"),
        pdata.join(r"Microsoft\Windows\WER\ReportQueue"),
        pdata.join(r"Microsoft\Windows\WER\Temp"),
        win.join("Minidump"),
    ];
    if let Some(ref l) = local {
        crash_dirs.push(l.join("CrashDumps"));
    }

    let explorer_dir = local
        .as_ref()
        .map(|l| l.join(r"Microsoft\Windows\Explorer"))
        .unwrap_or_default();

    let mut specs = vec![
        TargetSpec {
            id: "user_temp",
            category: "temp",
            title: "USER TEMP FILES",
            desc: "Temporary installer files, extractors and app scratch data in %TEMP%.",
            needs_admin: false,
            default_checked: true,
            kind: TargetKind::DirContents(user_temp),
        },
        TargetSpec {
            id: "win_temp",
            category: "temp",
            title: "WINDOWS SYSTEM TEMP",
            desc: "System-wide temporary files in C:\\Windows\\Temp.",
            needs_admin: true,
            default_checked: true,
            kind: TargetKind::DirContents(vec![win.join("Temp")]),
        },
        TargetSpec {
            id: "wu_cache",
            category: "windows",
            title: "WINDOWS UPDATE DOWNLOAD CACHE",
            desc: "Downloaded update packages left in SoftwareDistribution\\Download.",
            needs_admin: true,
            default_checked: true,
            kind: TargetKind::DirContents(vec![win.join(r"SoftwareDistribution\Download")]),
        },
        TargetSpec {
            id: "do_cache",
            category: "windows",
            title: "DELIVERY OPTIMIZATION CACHE",
            desc: "Cached Windows Update & Store P2P chunks in DeliveryOptimization\\Cache.",
            needs_admin: true,
            default_checked: true,
            kind: TargetKind::DirContents(vec![win.join(
                r"ServiceProfiles\NetworkService\AppData\Local\Microsoft\Windows\DeliveryOptimization\Cache",
            )]),
        },
        TargetSpec {
            id: "browser_caches",
            category: "caches",
            title: "BROWSER DISK CACHES",
            desc: "Chrome, Edge, Brave, Opera, Vivaldi & Firefox disk/GPU caches only (cookies, logins & history are untouched).",
            needs_admin: false,
            default_checked: true,
            kind: TargetKind::DirContents(browser_cache_dirs()),
        },
        TargetSpec {
            id: "dx_cache",
            category: "caches",
            title: "DIRECTX SHADER CACHE",
            desc: "Compiled DirectX shader files in D3DSCache (rebuilt automatically when needed).",
            needs_admin: false,
            default_checked: true,
            kind: TargetKind::DirContents(dx_cache),
        },
        TargetSpec {
            id: "gpu_cache",
            category: "caches",
            title: "NVIDIA / AMD / INTEL SHADER CACHES",
            desc: "Stale GPU driver shader caches that accumulate gigabytes after driver updates.",
            needs_admin: false,
            default_checked: true,
            kind: TargetKind::DirContents(gpu_cache_dirs()),
        },
        TargetSpec {
            id: "crash_dumps",
            category: "logs",
            title: "CRASH DUMPS & ERROR REPORTS",
            desc: "WER error report archives, App CrashDumps and kernel Minidumps.",
            needs_admin: false,
            default_checked: true,
            kind: TargetKind::DirContents(crash_dirs),
        },
        TargetSpec {
            id: "thumb_cache",
            category: "caches",
            title: "THUMBNAIL & ICON CACHES",
            desc: "Explorer thumbcache_*.db and iconcache_*.db files (rebuilt cleanly by Explorer).",
            needs_admin: false,
            default_checked: true,
            kind: TargetKind::FilePrefix(explorer_dir, vec!["thumbcache_", "iconcache_"]),
        },
        TargetSpec {
            id: "win_logs",
            category: "logs",
            title: "WINDOWS CBS / DISM / PANTHER LOGS",
            desc: "Old servicing, DISM and setup logs in Windows\\Logs and Windows\\Panther.",
            needs_admin: true,
            default_checked: false,
            kind: TargetKind::DirContents(vec![
                win.join(r"Logs\CBS"),
                win.join(r"Logs\DISM"),
                win.join("Panther"),
            ]),
        },
        TargetSpec {
            id: "prefetch",
            category: "windows",
            title: "WINDOWS PREFETCH CACHE",
            desc: "Boot/app prefetch trace files in C:\\Windows\\Prefetch (optional; Windows rebuilds active apps).",
            needs_admin: true,
            default_checked: false,
            kind: TargetKind::DirContents(vec![win.join("Prefetch")]),
        },
        TargetSpec {
            id: "recycle_bin",
            category: "temp",
            title: "RECYCLE BIN",
            desc: "Permanently empty all deleted items currently sitting in the Windows Recycle Bin.",
            needs_admin: false,
            default_checked: false,
            kind: TargetKind::RecycleBin,
        },
    ];
    // Ensure paths list is deterministic
    for s in &mut specs {
        if let TargetKind::DirContents(ref mut dirs) = s.kind {
            dirs.retain(|p| !p.as_os_str().is_empty());
        }
    }
    specs
}

fn is_protected_temp_entry(path: &Path) -> bool {
    let low = path.to_string_lossy().to_lowercase();
    low.contains("abu-webview") || low.contains("io.abu.uninstaller")
}

fn measure_dir(dir: &Path) -> (u64, u64) {
    if !dir.is_dir() {
        return (0, 0);
    }
    let mut bytes = 0u64;
    let mut files = 0u64;
    for ent in WalkDir::new(dir).follow_links(false).into_iter().flatten() {
        if ent.file_type().is_file() && !is_protected_temp_entry(ent.path()) {
            if let Ok(meta) = ent.metadata() {
                bytes = bytes.saturating_add(meta.len());
                files = files.saturating_add(1);
            }
        }
    }
    (bytes, files)
}

fn query_recycle_bin() -> (u64, u64) {
    unsafe {
        let mut info = SHQUERYRBINFO {
            cbSize: std::mem::size_of::<SHQUERYRBINFO>() as u32,
            ..Default::default()
        };
        if SHQueryRecycleBinW(PCWSTR::null(), &mut info).is_ok() {
            (info.i64Size.max(0) as u64, info.i64NumItems.max(0) as u64)
        } else {
            (0, 0)
        }
    }
}

pub fn scan() -> Vec<CleanTarget> {
    build_specs()
        .into_iter()
        .map(|spec| {
            let (bytes, files, paths) = match &spec.kind {
                TargetKind::DirContents(dirs) => {
                    let mut b = 0u64;
                    let mut f = 0u64;
                    let mut ps = Vec::new();
                    for d in dirs {
                        ps.push(d.to_string_lossy().to_string());
                        let (db, df) = measure_dir(d);
                        b = b.saturating_add(db);
                        f = f.saturating_add(df);
                    }
                    (b, f, ps)
                }
                TargetKind::FilePrefix(dir, prefixes) => {
                    let mut b = 0u64;
                    let mut f = 0u64;
                    if let Ok(rd) = std::fs::read_dir(dir) {
                        for ent in rd.flatten() {
                            let name = ent.file_name().to_string_lossy().to_lowercase();
                            if prefixes.iter().any(|p| name.starts_with(p)) {
                                if let Ok(meta) = ent.metadata() {
                                    if meta.is_file() {
                                        b = b.saturating_add(meta.len());
                                        f = f.saturating_add(1);
                                    }
                                }
                            }
                        }
                    }
                    (b, f, vec![dir.to_string_lossy().to_string()])
                }
                TargetKind::RecycleBin => {
                    let (b, f) = query_recycle_bin();
                    (b, f, vec!["Windows Recycle Bin".into()])
                }
            };
            CleanTarget {
                id: spec.id.to_string(),
                category: spec.category.to_string(),
                title: spec.title.to_string(),
                desc: spec.desc.to_string(),
                bytes,
                files,
                needs_admin: spec.needs_admin,
                default_checked: spec.default_checked,
                paths,
            }
        })
        .collect()
}

fn clean_dir_contents(dir: &Path, dry_run: bool) -> (u64, u64, u64) {
    if !dir.is_dir() {
        return (0, 0, 0);
    }
    let mut freed = 0u64;
    let mut removed = 0u64;
    let mut skipped = 0u64;

    // Walk bottom-up so files are deleted before their empty subdirectories.
    let entries: Vec<_> = WalkDir::new(dir)
        .min_depth(1)
        .contents_first(true)
        .follow_links(false)
        .into_iter()
        .flatten()
        .collect();

    for ent in entries {
        let p = ent.path();
        if is_protected_temp_entry(p) {
            continue;
        }
        if ent.file_type().is_file() {
            let sz = ent.metadata().map(|m| m.len()).unwrap_or(0);
            if dry_run {
                freed = freed.saturating_add(sz);
                removed = removed.saturating_add(1);
            } else if std::fs::remove_file(p).is_ok() {
                freed = freed.saturating_add(sz);
                removed = removed.saturating_add(1);
            } else {
                skipped = skipped.saturating_add(1);
            }
        } else if ent.file_type().is_dir() && !dry_run {
            let _ = std::fs::remove_dir(p);
        }
    }
    (freed, removed, skipped)
}

pub fn clean(ids: &[String], dry_run: bool) -> CleanReport {
    let started = std::time::Instant::now();
    let specs = build_specs();
    let mut items = Vec::new();
    let mut total_bytes = 0u64;
    let mut total_files = 0u64;
    let mut total_skipped = 0u64;

    for id in ids {
        let Some(spec) = specs.iter().find(|s| s.id == id.as_str()) else {
            items.push(CleanItemResult {
                id: id.clone(),
                title: id.clone(),
                ok: false,
                bytes_freed: 0,
                files_removed: 0,
                skipped: 0,
                message: format!("unknown clean target: {id}"),
            });
            continue;
        };

        let res = match &spec.kind {
            TargetKind::DirContents(dirs) => {
                let mut b = 0u64;
                let mut f = 0u64;
                let mut sk = 0u64;
                for d in dirs {
                    let (db, df, dsk) = clean_dir_contents(d, dry_run);
                    b = b.saturating_add(db);
                    f = f.saturating_add(df);
                    sk = sk.saturating_add(dsk);
                }
                let msg = if dry_run {
                    format!("dry run: would remove {f} files")
                } else if sk > 0 {
                    format!("removed {f} files ({sk} locked/skipped)")
                } else {
                    format!("removed {f} files")
                };
                CleanItemResult {
                    id: spec.id.into(),
                    title: spec.title.into(),
                    ok: true,
                    bytes_freed: b,
                    files_removed: f,
                    skipped: sk,
                    message: msg,
                }
            }
            TargetKind::FilePrefix(dir, prefixes) => {
                let mut b = 0u64;
                let mut f = 0u64;
                let mut sk = 0u64;
                if let Ok(rd) = std::fs::read_dir(dir) {
                    for ent in rd.flatten() {
                        let name = ent.file_name().to_string_lossy().to_lowercase();
                        if prefixes.iter().any(|p| name.starts_with(p)) {
                            let sz = ent.metadata().map(|m| m.len()).unwrap_or(0);
                            if dry_run {
                                b = b.saturating_add(sz);
                                f = f.saturating_add(1);
                            } else if std::fs::remove_file(ent.path()).is_ok() {
                                b = b.saturating_add(sz);
                                f = f.saturating_add(1);
                            } else {
                                sk = sk.saturating_add(1);
                            }
                        }
                    }
                }
                CleanItemResult {
                    id: spec.id.into(),
                    title: spec.title.into(),
                    ok: true,
                    bytes_freed: b,
                    files_removed: f,
                    skipped: sk,
                    message: if dry_run {
                        format!("dry run: would remove {f} cache files")
                    } else if sk > 0 {
                        format!("removed {f} cache files ({sk} in use by Explorer)")
                    } else {
                        format!("removed {f} cache files")
                    },
                }
            }
            TargetKind::RecycleBin => {
                let (b, f) = query_recycle_bin();
                if dry_run {
                    CleanItemResult {
                        id: spec.id.into(),
                        title: spec.title.into(),
                        ok: true,
                        bytes_freed: b,
                        files_removed: f,
                        skipped: 0,
                        message: format!("dry run: would empty {f} item(s)"),
                    }
                } else if f == 0 {
                    CleanItemResult {
                        id: spec.id.into(),
                        title: spec.title.into(),
                        ok: true,
                        bytes_freed: 0,
                        files_removed: 0,
                        skipped: 0,
                        message: "Recycle Bin is already empty".into(),
                    }
                } else {
                    let ok = unsafe {
                        SHEmptyRecycleBinW(
                            None,
                            PCWSTR::null(),
                            SHERB_NOCONFIRMATION | SHERB_NOPROGRESSUI | SHERB_NOSOUND,
                        )
                        .is_ok()
                    };
                    CleanItemResult {
                        id: spec.id.into(),
                        title: spec.title.into(),
                        ok,
                        bytes_freed: if ok { b } else { 0 },
                        files_removed: if ok { f } else { 0 },
                        skipped: 0,
                        message: if ok {
                            format!("emptied {f} item(s)")
                        } else {
                            "failed to empty Recycle Bin".into()
                        },
                    }
                }
            }
        };

        total_bytes = total_bytes.saturating_add(res.bytes_freed);
        total_files = total_files.saturating_add(res.files_removed);
        total_skipped = total_skipped.saturating_add(res.skipped);
        items.push(res);
    }

    CleanReport {
        total_bytes_freed: total_bytes,
        total_files_removed: total_files,
        total_skipped,
        dry_run,
        duration_ms: started.elapsed().as_millis() as u64,
        items,
    }
}

// ------------------------------------------------------------------ RAM monitor + trimmer

pub fn memory_status() -> MemoryInfo {
    unsafe {
        let mut ms = MEMORYSTATUSEX {
            dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
            ..Default::default()
        };
        if GlobalMemoryStatusEx(&mut ms).is_ok() {
            let total = ms.ullTotalPhys;
            let avail = ms.ullAvailPhys;
            let used = total.saturating_sub(avail);
            MemoryInfo {
                total_bytes: total,
                avail_bytes: avail,
                used_bytes: used,
                load_pct: ms.dwMemoryLoad,
                page_total_bytes: ms.ullTotalPageFile,
                page_avail_bytes: ms.ullAvailPageFile,
            }
        } else {
            MemoryInfo {
                total_bytes: 0,
                avail_bytes: 0,
                used_bytes: 0,
                load_pct: 0,
                page_total_bytes: 0,
                page_avail_bytes: 0,
            }
        }
    }
}

const SKIP_TRIM: &[&str] = &[
    "system",
    "registry",
    "smss.exe",
    "csrss.exe",
    "wininit.exe",
    "services.exe",
    "lsass.exe",
    "winlogon.exe",
    "memory compression",
];

/// Trims unused working-set pages from running non-critical processes using
/// Win32 EmptyWorkingSet, freeing physical RAM immediately.
pub fn trim_ram() -> RamTrimReport {
    let before = memory_status();
    let mut trimmed = 0u32;
    let mut skipped = 0u32;

    unsafe {
        if let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) {
            let mut entry = PROCESSENTRY32W {
                dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
                ..Default::default()
            };
            if Process32FirstW(snap, &mut entry).is_ok() {
                loop {
                    let pid = entry.th32ProcessID;
                    if pid > 4 {
                        let name: String = entry
                            .szExeFile
                            .iter()
                            .take_while(|c| **c != 0)
                            .map(|c| char::from_u32(*c as u32).unwrap_or('?'))
                            .collect();
                        let low = name.to_lowercase();
                        if SKIP_TRIM.contains(&low.as_str()) {
                            skipped += 1;
                        } else if let Ok(h) =
                            OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_SET_QUOTA, false, pid)
                        {
                            if EmptyWorkingSet(h).is_ok() {
                                trimmed += 1;
                            } else {
                                skipped += 1;
                            }
                            let _ = CloseHandle(h);
                        } else {
                            skipped += 1;
                        }
                    }
                    if Process32NextW(snap, &mut entry).is_err() {
                        break;
                    }
                }
            }
            let _ = CloseHandle(snap);
        }
    }

    let after = memory_status();
    let freed_bytes = after.avail_bytes.saturating_sub(before.avail_bytes);
    RamTrimReport {
        before,
        after,
        trimmed_processes: trimmed,
        skipped_processes: skipped,
        freed_bytes,
    }
}

// ------------------------------------------------------------------ Quick Actions + CompactOS

fn run_tool(bin: &str, args: &[&str]) -> Result<String, String> {
    let mut cmd = Command::new(bin);
    cmd.args(args);
    win::hide_console(&mut cmd);
    let out = cmd.output().map_err(|e| format!("{bin}: {e}"))?;
    let mut txt = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
    if !err.is_empty() {
        if !txt.is_empty() {
            txt.push('\n');
        }
        txt.push_str(&err);
    }
    if !out.status.success() {
        return Err(if txt.is_empty() {
            format!("{bin} exited with {}", out.status)
        } else {
            txt.chars().take(360).collect()
        });
    }
    Ok(txt)
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CompactOsInfo {
    pub enabled: bool,
    pub status_text: String,
}

pub fn compact_os_status() -> CompactOsInfo {
    match run_tool("compact.exe", &["/CompactOS:query"]) {
        Ok(text) => {
            let low = text.to_lowercase();
            // Windows English output: "The system is in the Compact state." vs "The system is not in the Compact state."
            let enabled = low.contains("is in the compact state")
                || (low.contains("compact") && !low.contains("not in the compact") && !low.contains("not compact"));
            let summary = text
                .lines()
                .map(str::trim)
                .find(|l| !l.is_empty())
                .unwrap_or("queried")
                .to_string();
            CompactOsInfo {
                enabled,
                status_text: summary,
            }
        }
        Err(e) => CompactOsInfo {
            enabled: false,
            status_text: e,
        },
    }
}

pub fn run_quick_action(id: &str) -> QuickActionResult {
    match id {
        "flush_dns" => match run_tool("ipconfig.exe", &["/flushdns"]) {
            Ok(out) => QuickActionResult {
                id: id.into(),
                ok: true,
                message: "DNS resolver cache flushed".into(),
                detail: out,
            },
            Err(e) => QuickActionResult {
                id: id.into(),
                ok: false,
                message: "DNS flush failed".into(),
                detail: e,
            },
        },
        "reset_network" => {
            if !win::is_elevated() {
                return QuickActionResult {
                    id: id.into(),
                    ok: false,
                    message: "administrator rights required".into(),
                    detail: "Elevate Abu Uninstaller to reset Winsock and TCP/IP stack.".into(),
                };
            }
            let r1 = run_tool("ipconfig.exe", &["/flushdns"]);
            let r2 = run_tool("netsh.exe", &["winsock", "reset"]);
            match (r1, r2) {
                (Ok(_), Ok(w)) => QuickActionResult {
                    id: id.into(),
                    ok: true,
                    message: "DNS flushed & Winsock reset (reboot recommended)".into(),
                    detail: w,
                },
                (_, Err(e)) | (Err(e), _) => QuickActionResult {
                    id: id.into(),
                    ok: false,
                    message: "network stack reset failed".into(),
                    detail: e,
                },
            }
        }
        "restart_explorer" => {
            win::refresh_shell();
            QuickActionResult {
                id: id.into(),
                ok: true,
                message: "Windows Explorer restarted".into(),
                detail: "Shell, taskbar and context menus refreshed.".into(),
            }
        }
        "compact_os_on" => {
            if !win::is_elevated() {
                return QuickActionResult {
                    id: id.into(),
                    ok: false,
                    message: "administrator rights required".into(),
                    detail: "Elevate Abu Uninstaller to enable CompactOS.".into(),
                };
            }
            match run_tool("compact.exe", &["/CompactOS:always"]) {
                Ok(out) => QuickActionResult {
                    id: id.into(),
                    ok: true,
                    message: "CompactOS enabled — OS binaries compressed".into(),
                    detail: out,
                },
                Err(e) => QuickActionResult {
                    id: id.into(),
                    ok: false,
                    message: "CompactOS enable failed".into(),
                    detail: e,
                },
            }
        }
        "compact_os_off" => {
            if !win::is_elevated() {
                return QuickActionResult {
                    id: id.into(),
                    ok: false,
                    message: "administrator rights required".into(),
                    detail: "Elevate Abu Uninstaller to disable CompactOS.".into(),
                };
            }
            match run_tool("compact.exe", &["/CompactOS:never"]) {
                Ok(out) => QuickActionResult {
                    id: id.into(),
                    ok: true,
                    message: "CompactOS disabled — OS binaries uncompressed".into(),
                    detail: out,
                },
                Err(e) => QuickActionResult {
                    id: id.into(),
                    ok: false,
                    message: "CompactOS disable failed".into(),
                    detail: e,
                },
            }
        }
        "winsxs_cleanup" => {
            if !win::is_elevated() {
                return QuickActionResult {
                    id: id.into(),
                    ok: false,
                    message: "administrator rights required".into(),
                    detail: "Elevate Abu Uninstaller to run DISM WinSxS Component Cleanup.".into(),
                };
            }
            match run_tool(
                "Dism.exe",
                &["/Online", "/Cleanup-Image", "/StartComponentCleanup"],
            ) {
                Ok(out) => QuickActionResult {
                    id: id.into(),
                    ok: true,
                    message: "WinSxS component store cleanup completed".into(),
                    detail: out,
                },
                Err(e) => QuickActionResult {
                    id: id.into(),
                    ok: false,
                    message: "WinSxS cleanup failed".into(),
                    detail: e,
                },
            }
        }
        "restore_point" => {
            if !win::is_elevated() {
                return QuickActionResult {
                    id: id.into(),
                    ok: false,
                    message: "administrator rights required".into(),
                    detail: "Elevate Abu Uninstaller to create a System Restore Point.".into(),
                };
            }
            let stamp = chrono::Local::now().format("%Y-%m-%d %H:%M").to_string();
            let ps = format!(
                "Checkpoint-Computer -Description 'Abu Uninstaller Utility ({stamp})' -RestorePointType 'MODIFY_SETTINGS'"
            );
            match run_tool("powershell.exe", &["-NoProfile", "-NonInteractive", "-Command", &ps]) {
                Ok(out) => QuickActionResult {
                    id: id.into(),
                    ok: true,
                    message: format!("Restore point created ({stamp})"),
                    detail: out,
                },
                Err(e) => QuickActionResult {
                    id: id.into(),
                    ok: false,
                    message: "Restore point failed (System Protection may be off or rate-limited)".into(),
                    detail: e,
                },
            }
        }
        _ => QuickActionResult {
            id: id.into(),
            ok: false,
            message: format!("unknown quick action: {id}"),
            detail: String::new(),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clean_specs_have_unique_ids() {
        let specs = build_specs();
        assert!(specs.len() >= 10);
        let mut ids: Vec<&str> = specs.iter().map(|s| s.id).collect();
        ids.sort();
        ids.dedup();
        assert_eq!(ids.len(), specs.len());
    }

    #[test]
    fn protects_own_webview_temp_folder() {
        assert!(is_protected_temp_entry(Path::new(r"C:\Temp\abu-webview\EBWebView")));
        assert!(is_protected_temp_entry(Path::new(r"C:\Users\me\AppData\Local\io.abu.uninstaller")));
        assert!(!is_protected_temp_entry(Path::new(r"C:\Temp\random-installer.tmp")));
    }

    #[test]
    fn memory_status_returns_nonzero_total_on_windows() {
        let m = memory_status();
        assert!(m.total_bytes > 0);
        assert!(m.used_bytes <= m.total_bytes);
    }

    #[test]
    fn clean_dry_run_handles_unknown_target() {
        let rep = clean(&["nonexistent_target".into()], true);
        assert!(rep.dry_run);
        assert_eq!(rep.items.len(), 1);
        assert!(!rep.items[0].ok);
    }
}
