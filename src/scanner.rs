//! Discovers every trace an application leaves on disk.
use std::path::{Path, PathBuf};
use std::time::Instant;

use walkdir::WalkDir;

use crate::model::{AppEntry, ProcHit, ScanResult, Target};
use crate::win;

const MAX_DEPTH: usize = 14;

pub fn dir_stats(path: &Path) -> (u64, u64) {
    let mut bytes = 0u64;
    let mut files = 0u64;
    for entry in WalkDir::new(path)
        .max_depth(MAX_DEPTH)
        .follow_links(false)
        .into_iter()
        .filter_map(|e| e.ok())
    {
        if entry.file_type().is_file() {
            if let Ok(meta) = entry.metadata() {
                bytes += meta.len();
                files += 1;
            }
        }
    }
    (bytes, files)
}

fn env_dir(var: &str, suffix: &str) -> Option<PathBuf> {
    let base = std::env::var_os(var)?;
    let mut p = PathBuf::from(base);
    for part in suffix.split('/').filter(|s| !s.is_empty()) {
        p.push(part);
    }
    Some(p)
}

pub struct Candidate {
    pub kind: String,
    pub label: String,
    pub path: PathBuf,
    pub detail: String,
    pub risk: String,
}

/// Directories the uninstaller must never touch, whatever the name match says:
/// its own WebView2 profile, its own install folder, and any sibling build
/// output. Without this, an app whose name overlaps this tool's own would make
/// the scanner offer to erase the program that is running it.
pub fn is_self_path(path: &Path) -> bool {
    let lower = path.to_string_lossy().to_lowercase();
    if lower.contains("io.abu.uninstaller") || lower.contains("abu-webview") {
        return true;
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let dir = dir.to_string_lossy().to_lowercase();
            if !dir.is_empty() && (lower == dir || lower.starts_with(&(dir.clone() + "\\"))) {
                return true;
            }
        }
    }
    false
}

fn push_dir(out: &mut Vec<Candidate>, kind: &str, label: &str, path: PathBuf, detail: &str) {
    if path.as_os_str().is_empty() {
        return;
    }
    if !path.exists() || is_self_path(&path) {
        return;
    }
    out.push(Candidate {
        kind: kind.to_string(),
        label: label.to_string(),
        path,
        detail: detail.to_string(),
        risk: "normal".to_string(),
    });
}

pub fn slug_candidates(app: &AppEntry) -> Vec<String> {
    let mut slugs = Vec::new();
    let name = app.name.trim();
    slugs.push(name.to_string());
    let squashed: String = name.chars().filter(|c| c.is_alphanumeric()).collect();
    if squashed != name && squashed.len() > 2 {
        slugs.push(squashed);
    }
    let first = name.split_whitespace().next().unwrap_or("").to_string();
    if first.len() > 3 {
        slugs.push(first);
    }
    if let Some(p) = &app.publisher {
        let p = p.trim();
        if p.len() > 2 {
            slugs.push(p.to_string());
        }
    }
    slugs.sort();
    slugs.dedup();
    slugs
}

fn children_matching(root: &Path, app: &AppEntry, kind: &str, label: &str, out: &mut Vec<Candidate>) {
    let entries = match std::fs::read_dir(root) {
        Ok(e) => e,
        Err(_) => return,
    };
    let slugs: Vec<String> = slug_candidates(app).iter().map(|s| s.to_lowercase()).collect();
    let publishers: Vec<String> = app
        .publisher
        .as_ref()
        .map(|p| vec![p.to_lowercase()])
        .unwrap_or_default();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() || is_self_path(&path) {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_lowercase();
        let hit = slugs.iter().any(|s| !s.is_empty() && name.contains(s.as_str()))
            || publishers.iter().any(|p| p.len() > 3 && name == *p);
        if hit {
            push_dir(out, kind, &format!("{} - {}", label, entry.file_name().to_string_lossy()), path, label);
        }
    }
}

pub fn candidates(app: &AppEntry) -> Vec<Candidate> {
    let mut out: Vec<Candidate> = Vec::new();
    let slugs = slug_candidates(app);

    // 1. Declared install directory.
    if let Some(loc) = &app.install_location {
        let p = PathBuf::from(loc);
        if p.exists() && p.parent().map(|x| x.as_os_str().len() > 3).unwrap_or(false) {
            push_dir(&mut out, "install", "INSTALL DIRECTORY", p, "Declared InstallLocation");
        }
    }

    // 2. Program Files siblings.
    for var in ["ProgramFiles", "ProgramFiles(x86)", "ProgramW6432"] {
        if let Some(base) = std::env::var_os(var) {
            children_matching(Path::new(&base), app, "programs", "PROGRAM FILES", &mut out);
        }
    }

    // 3. Per-user data.
    let roaming = env_dir("APPDATA", "");
    let local = env_dir("LOCALAPPDATA", "");
    let local_low = env_dir("LOCALAPPDATA", "..");
    if let Some(base) = roaming {
        children_matching(&base, app, "userdata", "APPDATA", &mut out);
    }
    if let Some(base) = local {
        children_matching(&base, app, "userdata", "LOCALAPPDATA", &mut out);
        for sub in ["Programs", "Packages", "Temp"] {
            let p = base.join(sub);
            if p.exists() {
                children_matching(&p, app, "userdata", "LOCALAPPDATA", &mut out);
            }
        }
    }
    if let Some(base) = local_low {
        let p = base.join("LocalLow");
        if p.exists() {
            children_matching(&p, app, "userdata", "LOCALAPPDATA LOW", &mut out);
        }
    }

    // 4. Roaming profiles for all users.
    if let Ok(pd) = std::env::var("ProgramData") {
        let base = PathBuf::from(pd);
        children_matching(&base, app, "userdata", "PROGRAMDATA", &mut out);
    }

    // 5. Cache / temp siblings.
    if let Ok(tmp) = std::env::var("TEMP") {
        let base = PathBuf::from(tmp);
        if let Some(parent) = base.parent() {
            children_matching(parent, app, "cache", "TEMP", &mut out);
        }
    }

    // 6. Start-menu shortcuts.
    let start_menu_roots = [
        env_dir("ProgramData", "Microsoft/Windows/Start Menu/Programs"),
        env_dir("APPDATA", "Microsoft/Windows/Start Menu/Programs"),
    ];
    for root in start_menu_roots.into_iter().flatten() {
        if !root.exists() {
            continue;
        }
        for entry in WalkDir::new(&root).max_depth(3).into_iter().filter_map(|e| e.ok()) {
            if !entry.file_type().is_file() {
                continue;
            }
            let fname = entry.file_name().to_string_lossy().to_lowercase();
            if !fname.ends_with(".lnk") {
                continue;
            }
            let stem = fname.trim_end_matches(".lnk").to_string();
            let hit = slugs.iter().any(|s| {
                let s = s.to_lowercase();
                s.len() > 3 && stem.contains(&s)
            });
            if hit {
                out.push(Candidate {
                    kind: "shortcut".to_string(),
                    label: "START MENU SHORTCUT".to_string(),
                    path: entry.path().to_path_buf(),
                    detail: "Start menu entry".to_string(),
                    risk: "normal".to_string(),
                });
            }
        }
    }

    // 7. Desktop shortcuts.
    let desktop_roots = [
        env_dir("USERPROFILE", "Desktop"),
        env_dir("PUBLIC", "Desktop"),
    ];
    for root in desktop_roots.into_iter().flatten() {
        if !root.exists() {
            continue;
        }
        for entry in std::fs::read_dir(&root).into_iter().flatten().flatten() {
            let path = entry.path();
            let fname = entry.file_name().to_string_lossy().to_lowercase();
            if !fname.ends_with(".lnk") {
                continue;
            }
            let stem = fname.trim_end_matches(".lnk").to_string();
            if slugs.iter().any(|s| {
                let s = s.to_lowercase();
                s.len() > 3 && stem.contains(&s)
            }) {
                out.push(Candidate {
                    kind: "shortcut".to_string(),
                    label: "DESKTOP SHORTCUT".to_string(),
                    path,
                    detail: "Desktop entry".to_string(),
                    risk: "normal".to_string(),
                });
            }
        }
    }

    // 8. Services registered by the app.
    for svc in crate::services::matching_services(app) {
        out.push(Candidate {
            kind: "service".to_string(),
            label: "WINDOWS SERVICE".to_string(),
            path: PathBuf::from(&svc),
            detail: "Registered service".to_string(),
            risk: "elevated".to_string(),
        });
    }

    // 9. Scheduled tasks.
    for task in crate::tasks::matching_tasks(&slugs) {
        out.push(Candidate {
            kind: "task".to_string(),
            label: "SCHEDULED TASK".to_string(),
            path: PathBuf::from(&task),
            detail: "Task scheduler entry".to_string(),
            risk: "elevated".to_string(),
        });
    }

    out
}


/// Full scan: every on-disk trace, every registry key, every live process.
pub fn scan(app: &AppEntry) -> ScanResult {
    let started = Instant::now();
    let mut warnings: Vec<String> = Vec::new();
    let mut targets: Vec<Target> = Vec::new();
    let mut total_bytes = 0u64;
    let mut total_files = 0u64;

    let mut seen: Vec<String> = Vec::new();
    for cand in candidates(app) {
        let key = cand.path.to_string_lossy().to_lowercase();
        if seen.contains(&key) {
            continue;
        }
        seen.push(key);
        let exists = cand.path.exists();
        let (bytes, files) = if !exists {
            (0, 0)
        } else if cand.path.is_dir() {
            dir_stats(&cand.path)
        } else {
            (cand.path.metadata().map(|m| m.len()).unwrap_or(0), 1)
        };
        if cand.kind != "service" && cand.kind != "task" && bytes == 0 && files == 0 && exists {
            warnings.push(format!("empty or inaccessible: {}", cand.path.display()));
        }
        total_bytes += bytes;
        total_files += files;
        targets.push(Target {
            id: format!("t{}", targets.len()),
            kind: cand.kind,
            label: cand.label,
            path: cand.path.to_string_lossy().to_string(),
            detail: cand.detail,
            bytes,
            files,
            exists,
            risk: cand.risk,
            arch: String::new(),
        });
    }

    // The uninstall registry key itself, in whichever view actually holds it.
    // HKCU\\Software is shared between views, so probe 64-bit first and only
    // fall back to the 32-bit view: one key must not become two delete attempts.
    let key_arch = if crate::registry::key_exists_in(&app.hive, &app.key_path, "x64") {
        Some("x64")
    } else if crate::registry::key_exists_in(&app.hive, &app.key_path, "x86") {
        Some("x86")
    } else {
        None
    };
    if let Some(arch) = key_arch {
        targets.push(Target {
            id: format!("t{}", targets.len()),
            kind: "registry".to_string(),
            label: "UNINSTALL REGISTRY KEY".to_string(),
            path: format!("{}\\{}", app.hive, app.key_path),
            detail: format!("{}\\{} ({})", app.hive, app.key_path, arch),
            bytes: 0,
            files: 1,
            exists: true,
            risk: "elevated".to_string(),
            arch: arch.to_string(),
        });
    }

    // Vendor leftovers: software keys that belong to this app but no installer remembers.
    let mut seen_keys: Vec<String> = Vec::new();
    for (hive, arch, path) in crate::registry::orphan_keys(&app.name, app.publisher.as_deref().unwrap_or("")) {
        if path.to_lowercase().contains("uninstall") {
            continue;
        }
        // Registry reflection exposes many keys through both views; listing the
        // same key twice means deleting it twice and reporting a phantom failure.
        let fingerprint = format!("{}|{}", hive, path.to_lowercase());
        if seen_keys.contains(&fingerprint) {
            continue;
        }
        seen_keys.push(fingerprint);
        targets.push(Target {
            id: format!("t{}", targets.len()),
            kind: "registry".to_string(),
            label: "ORPHAN REGISTRY KEY".to_string(),
            path: format!("{}\\{}", hive, path),
            detail: format!(
                "Left behind by {} ({})",
                app.publisher.clone().unwrap_or_else(|| "the vendor".into()),
                arch
            ),
            bytes: 0,
            files: 1,
            exists: true,
            risk: "elevated".to_string(),
            arch,
        });
    }

    // Live processes that will block deletion.
    let mut processes: Vec<ProcHit> = Vec::new();
    if let Some(loc) = &app.install_location {
        for (pid, image) in win::processes_under(std::path::Path::new(loc)) {
            let name = image
                .file_name()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_default();
            processes.push(ProcHit {
                pid,
                name,
                path: image.to_string_lossy().to_string(),
            });
        }
    }

    ScanResult {
        targets,
        total_bytes,
        total_files,
        warnings,
        elapsed_ms: started.elapsed().as_millis() as u64,
        processes,
    }
}

/// Number of overwrite passes applied before a file is unlinked.
pub const SHRED_PASSES: u8 = 3;

/// Fill `dst` with the byte pattern for pass `index`: zeros, then ones, then
/// a pseudo-random stream. Deterministic per (pass, seed) so the work is
/// reproducible, but still a noise pattern no file carver can index.
fn fill_pass(dst: &mut [u8], index: u8, seed: u64) {
    match index {
        0 => dst.fill(0x00),
        1 => dst.fill(0xFF),
        _ => {
            let mut s = seed | 1;
            for b in dst.iter_mut() {
                s ^= s << 13;
                s ^= s >> 7;
                s ^= s << 17;
                *b = (s >> 24) as u8;
            }
        }
    }
}

/// Overwrite a file's contents before unlinking it, so the bytes are not
/// recoverable with a carving tool.
///
/// Three passes (zeros, ones, pseudo-random), each flushed and fsynced before
/// the next begins. This is not a guarantee on flash storage, where wear
/// levelling may relocate blocks, but it is the strongest thing a userspace
/// tool can do to a live volume. `buf` is only used for its size.
fn shred_file(path: &std::path::Path, buf: &[u8]) -> u64 {
    use std::io::{Seek, SeekFrom, Write};
    let len = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    if len == 0 {
        return 0;
    }
    let Ok(mut f) = std::fs::OpenOptions::new().write(true).open(path) else {
        return 0;
    };
    let chunk_max = if buf.is_empty() { 64 * 1024 } else { buf.len() };
    let mut scratch = vec![0u8; chunk_max];
    let seed = len ^ 0x9E37_79B9_7F4A_7C15;
    for pass in 0..SHRED_PASSES {
        fill_pass(&mut scratch, pass, seed.wrapping_add(pass as u64));
        if f.seek(SeekFrom::Start(0)).is_err() {
            break;
        }
        let mut written = 0u64;
        while written < len {
            let chunk = std::cmp::min(chunk_max as u64, len - written) as usize;
            if f.write_all(&scratch[..chunk]).is_err() {
                return 0;
            }
            written += chunk as u64;
        }
        let _ = f.flush();
        let _ = f.sync_all();
    }
    let _ = f.seek(SeekFrom::Start(0));
    len
}

#[cfg(test)]
mod shred_tests {
    use super::*;

    fn scratch_dir(tag: &str) -> std::path::PathBuf {
        let dir = std::env::current_dir()
            .unwrap()
            .join("target")
            .join(format!("shredtest-{}-{}", tag, std::process::id()));
        let _ = std::fs::create_dir_all(&dir);
        dir
    }

    #[test]
    fn passes_use_three_distinct_patterns() {
        let mut a = vec![0u8; 4096];
        let mut b = vec![0u8; 4096];
        let mut c = vec![0u8; 4096];
        let mut d = vec![0u8; 4096];
        fill_pass(&mut a, 0, 7);
        fill_pass(&mut b, 1, 7);
        fill_pass(&mut c, 2, 7);
        fill_pass(&mut d, 2, 7);
        assert!(a.iter().all(|x| *x == 0x00));
        assert!(b.iter().all(|x| *x == 0xFF));
        assert!(c.iter().any(|x| *x != 0x00) && c.iter().any(|x| *x != 0xFF));
        assert_eq!(c, d, "random pass must be reproducible for a given seed");
        let distinct = c.iter().filter(|x| **x > 0).count();
        assert!(distinct > 3000, "random pass looks degenerate: {}", distinct);
    }

    #[test]
    fn shred_overwrites_content_but_keeps_size() {
        let dir = scratch_dir("shred");
        let path = dir.join("payload.bin");
        let original = vec![0xAAu8; 300_000];
        std::fs::write(&path, &original).unwrap();
        let freed = shred_file(&path, &vec![0u8; 64 * 1024]);
        assert_eq!(freed, 300_000);
        let after = std::fs::read(&path).unwrap();
        assert_eq!(after.len(), original.len(), "size must not change");
        let still = after.iter().filter(|x| **x == 0xAA).count();
        assert!(
            still < after.len() / 100,
            "original bytes survived overwrite: {} of {}",
            still,
            after.len()
        );
        let _ = std::fs::remove_file(&path);
        let _ = std::fs::remove_dir_all(&dir);
    }
}

fn remove_dir_plain(path: &std::path::Path) -> Result<u64, String> {
    let mut freed = 0u64;
    if path.is_file() {
        freed += std::fs::metadata(path).map(|m| m.len()).unwrap_or(0);
        std::fs::remove_file(path).map_err(|e| e.to_string())?;
        return Ok(freed);
    }

    // Delete depth-first, collecting the FIRST real error instead of swallowing
    // it. Reporting "ok" while files survive is the one bug a shredder cannot
    // afford, so the caller decides from the return value, not from our hopes.
    let mut first_err: Option<String> = None;
    for entry in WalkDir::new(path)
        .max_depth(MAX_DEPTH)
        .contents_first(true)
        .follow_links(false)
        .into_iter()
        .filter_map(|e| e.ok())
    {
        let p = entry.path();
        if entry.file_type().is_dir() {
            if let Err(e) = std::fs::remove_dir(p) {
                if p != path && first_err.is_none() {
                    first_err = Some(e.to_string());
                }
            }
        } else {
            let len = entry.metadata().map(|m| m.len()).unwrap_or(0);
            match std::fs::remove_file(p) {
                Ok(_) => freed += len,
                Err(e) => {
                    if first_err.is_none() {
                        first_err = Some(e.to_string());
                    }
                }
            }
        }
    }
    if let Some(err) = first_err {
        return Err(err);
    }
    Ok(freed)
}

fn shred_dir(path: &std::path::Path, on_bytes: &mut dyn FnMut(u64)) -> Result<u64, String> {
    let buf = vec![0u8; 1024 * 1024];
    let mut freed = 0u64;
    if path.is_file() {
        let n = shred_file(path, &buf);
        let _ = std::fs::remove_file(path);
        on_bytes(n);
        return Ok(n);
    }
    let files: Vec<std::path::PathBuf> = WalkDir::new(path)
        .max_depth(MAX_DEPTH)
        .follow_links(false)
        .into_iter()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().is_file())
        .map(|e| e.path().to_path_buf())
        .collect();
    let mut first_err: Option<String> = None;
    for f in files {
        let n = shred_file(&f, &buf);
        if let Err(e) = std::fs::remove_file(&f) {
            if first_err.is_none() {
                first_err = Some(e.to_string());
            }
        }
        freed += n;
        on_bytes(n);
    }
    if let Err(e) = std::fs::remove_dir_all(path) {
        if first_err.is_none() {
            first_err = Some(e.to_string());
        }
    }
    match first_err {
        Some(e) => Err(e),
        None => Ok(freed),
    }
}

fn schedule_tree(path: &std::path::Path) -> u64 {
    let mut n = 0u64;
    if path.is_file() {
        if crate::win::schedule_delete_on_reboot(path) {
            n += 1;
        }
        return n;
    }
    for entry in WalkDir::new(path)
        .max_depth(MAX_DEPTH)
        .contents_first(true)
        .follow_links(false)
        .into_iter()
        .filter_map(|e| e.ok())
    {
        if crate::win::schedule_delete_on_reboot(entry.path()) {
            n += 1;
        }
    }
    n
}

pub struct RemoveCtx<'a> {
    pub app: &'a AppEntry,
    pub opts: &'a crate::model::RemoveOptions,
    pub emit: &'a dyn Fn(crate::model::Progress),
}

fn run_shell(command: &str) -> Result<(), String> {
    let mut cmd = std::process::Command::new("cmd.exe");
    cmd.args(["/C", command]);
    crate::win::hide_console(&mut cmd);
    match cmd.status() {
        Ok(s) if s.success() => Ok(()),
        Ok(s) => Err(format!("exit code {:?}", s.code())),
        Err(e) => Err(e.to_string()),
    }
}

/// The real thing: uninstall, kill the processes, shred the files, nuke the keys.
pub fn remove(targets: &[crate::model::Target], ctx: &RemoveCtx) -> crate::model::RemoveReport {
    use std::cell::Cell;

    let started = Instant::now();
    let total = targets.len() as u64;
    let mut steps: Vec<crate::model::StepResult> = Vec::new();
    let bytes_done: Cell<u64> = Cell::new(0);
    let mut bytes_reclaimed = 0u64;
    let mut failed = 0u64;
    let mut ok = 0u64;
    let mut reboot_required = false;
    let mut blocked = 0u64;
    let mut skipped = 0u64;
    let force = ctx.opts.force;
    let mut queued_reboot = 0u64;
    let mut restore_point: Option<String> = None;

    let mut record = |step: crate::model::StepResult, index: u64| {
        if step.status == "ok" || step.status == "queued" {
            ok += 1;
        } else if step.status == "failed" {
            failed += 1;
        } else if step.status == "blocked" {
            blocked += 1;
            failed += 1;
        } else if step.status == "skipped" {
            skipped += 1;
        }
        (ctx.emit)(crate::model::Progress {
            index,
            total,
            label: step.label.clone(),
            path: step.path.clone(),
            status: step.status.clone(),
            detail: step.detail.clone(),
            bytes: step.bytes,
            bytes_done: bytes_done.get(),
        });
        steps.push(step);
    };

    // 0. Optional safety net: a System Restore checkpoint before we touch anything.
    if ctx.opts.create_restore_point && !ctx.opts.dry_run {
        let desc = format!("Abu Uninstaller checkpoint before removing {}", ctx.app.name);
        let mut cmd = std::process::Command::new("powershell.exe");
        cmd.args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            &format!(
                "Checkpoint-Computer -Description \"{}\" -RestorePointType MODIFY_SETTINGS",
                desc.replace('"', "'")
            ),
        ]);
        crate::win::hide_console(&mut cmd);
        let res = cmd.status();
        let (status, detail) = match res {
            Ok(s) if s.success() => ("ok".to_string(), "checkpoint created".to_string()),
            Ok(s) => (
                "blocked".to_string(),
                format!("exit code {:?} - needs administrator and System Protection enabled", s.code()),
            ),
            Err(e) => ("failed".to_string(), e.to_string()),
        };
        restore_point = Some(detail.clone());
        record(
            crate::model::StepResult {
                target_id: "restore".into(),
                kind: "restore".into(),
                label: "SYSTEM RESTORE POINT".into(),
                path: desc,
                status,
                detail,
                bytes: 0,
            },
            0,
        );
    }

    // 1. Stop the app before touching its files. Forced mode also hunts tray
    //    agents by image name: they usually live in a shared vendor folder,
    //    not under the install directory, and they are what keeps a lock.
    if ctx.opts.kill_processes {
        let mut victims: Vec<(u32, String)> = Vec::new();
        if let Some(loc) = &ctx.app.install_location {
            for (pid, image) in crate::win::processes_under(std::path::Path::new(loc)) {
                victims.push((pid, image.to_string_lossy().to_string()));
            }
        }
        if force || ctx.app.install_location.is_none() {
            let token = ctx
                .app
                .name
                .split(|c: char| c == ' ' || c == '-' || c == '_')
                .filter(|s| s.len() >= 4)
                .next()
                .unwrap_or("")
                .to_string();
            if token.len() >= 4 {
                for (pid, image) in crate::win::processes_named(&token) {
                    let p = image.to_string_lossy().to_string();
                    if !victims.iter().any(|(_, e)| e.eq_ignore_ascii_case(&p)) {
                        victims.push((pid, p));
                    }
                }
            }
        }
        for (pid, image) in victims {
            let killed = crate::win::terminate_pid(pid);
            record(
                crate::model::StepResult {
                    target_id: "proc".into(),
                    kind: "process".into(),
                    label: "TERMINATED PROCESS".into(),
                    path: image,
                    status: if killed { "ok".into() } else { "failed".into() },
                    detail: format!("pid {}", pid),
                    bytes: 0,
                },
                0,
            );
        }
    }

    // 2. Hand off to the vendor's own uninstaller, unless this is a forced run.
    //    MSI products go straight to msiexec with /qn: deleting an MSI
    //    product's uninstall key without telling Windows Installer is the
    //    classic reason an app comes back on the next MSI operation.
    if ctx.opts.run_uninstaller && !ctx.opts.force && !ctx.opts.dry_run {
        let cmdline: Option<String> = if ctx.app.is_msi {
            ctx.app
                .product_code
                .as_ref()
                .map(|code| format!("msiexec /x {} /qn /norestart", code))
        } else {
            ctx.app
                .quiet_uninstall_string
                .clone()
                .or_else(|| ctx.app.uninstall_string.clone())
        };
        if let Some(cmdline) = cmdline {
            let result = run_shell(&cmdline);
            record(
                crate::model::StepResult {
                    target_id: "uninstaller".into(),
                    kind: "uninstaller".into(),
                    label: "VENDOR UNINSTALLER".into(),
                    path: cmdline.chars().take(180).collect(),
                    status: if result.is_ok() { "ok".into() } else { "failed".into() },
                    detail: result.err().unwrap_or_else(|| "completed".into()),
                    bytes: 0,
                },
                0,
            );
        }
    }
    // 2. Every discovered trace, one at a time.
    for (i, target) in targets.iter().enumerate() {
        let path = std::path::Path::new(&target.path);
        let index = i as u64 + 1;
        let base = crate::model::StepResult {
            target_id: target.id.clone(),
            kind: target.kind.clone(),
            label: target.label.clone(),
            path: target.path.clone(),
            status: "skipped".into(),
            detail: String::new(),
            bytes: target.bytes,
        };

        match target.kind.as_str() {
            "service" => {
                if ctx.opts.dry_run {
                    record(
                        crate::model::StepResult {
                            status: "skipped".into(),
                            detail: "dry run".into(),
                            ..base
                        },
                        index,
                    );
                    continue;
                }
                crate::services::stop_service(&target.path);
                let res = crate::services::delete_service(&target.path);
                record(
                    crate::model::StepResult {
                        status: if res.is_ok() { "ok".into() } else { "failed".into() },
                        detail: res.err().unwrap_or_else(|| "service deleted".into()),
                        ..base
                    },
                    index,
                );
            }
            "task" => {
                if ctx.opts.dry_run {
                    record(
                        crate::model::StepResult {
                            status: "skipped".into(),
                            detail: "dry run".into(),
                            ..base
                        },
                        index,
                    );
                    continue;
                }
                let res = crate::tasks::delete_task(&target.path);
                record(
                    crate::model::StepResult {
                        status: if res.is_ok() { "ok".into() } else { "failed".into() },
                        detail: res.err().unwrap_or_else(|| "task deleted".into()),
                        ..base
                    },
                    index,
                );
            }
            "registry" => {
                if !ctx.opts.wipe_registry {
                    record(
                        crate::model::StepResult {
                            status: "skipped".into(),
                            detail: "registry wipe disabled".into(),
                            ..base
                        },
                        index,
                    );
                    continue;
                }
                if ctx.opts.dry_run {
                    record(
                        crate::model::StepResult {
                            status: "skipped".into(),
                            detail: "dry run".into(),
                            ..base
                        },
                        index,
                    );
                    continue;
                }
                let split = target.path.split_once('\\');
                let (hive, rest) = match split {
                    Some(v) => v,
                    None => {
                        record(
                            crate::model::StepResult {
                                status: "failed".into(),
                                detail: "malformed key".into(),
                                ..base
                            },
                            index,
                        );
                        continue;
                    }
                };
                let view = if target.arch.is_empty() { "x64" } else { target.arch.as_str() };
                let mut res = crate::registry::delete_raw_key(hive, rest, view);
                if res.is_err() && force {
                    // Forced mode: the key may be visible through the other view,
                    // or live physically under WOW6432Node. Try everything.
                    for alt in ["x64", "x86"] {
                        if crate::registry::delete_raw_key(hive, rest, alt).is_ok() {
                            res = Ok(());
                            break;
                        }
                    }
                }
                let err = res.err();
                record(
                    crate::model::StepResult {
                        status: if err.is_none() { "ok".into() } else { "failed".into() },
                        detail: err.unwrap_or_else(|| "key removed".into()),
                        ..base
                    },
                    index,
                );
            }
            _ => {
                if ctx.opts.dry_run {
                    record(
                        crate::model::StepResult {
                            status: "skipped".into(),
                            detail: "dry run - nothing written".into(),
                            ..base
                        },
                        index,
                    );
                    continue;
                }
                if !path.exists() {
                    record(
                        crate::model::StepResult {
                            status: "skipped".into(),
                            detail: "already gone".into(),
                            ..base
                        },
                        index,
                    );
                    continue;
                }
                let last_emit: Cell<u64> = Cell::new(bytes_done.get());
                let label = base.label.clone();
                let tpath = base.path.clone();
                let tbytes = base.bytes;
                let result = {
                    let mut on_bytes = |n: u64| {
                        let now = bytes_done.get() + n;
                        bytes_done.set(now);
                        if now - last_emit.get() > 4 * 1024 * 1024 || n == 0 {
                            last_emit.set(now);
                            (ctx.emit)(crate::model::Progress {
                                index,
                                total,
                                label: label.clone(),
                                path: tpath.clone(),
                                status: "working".into(),
                                detail: "overwriting".into(),
                                bytes: tbytes,
                                bytes_done: now,
                            });
                        }
                    };
                    if ctx.opts.secure_erase {
                        shred_dir(path, &mut on_bytes)
                    } else if ctx.opts.recycle_bin {
                        if crate::win::recycle(path) {
                            Ok(target.bytes)
                        } else {
                            remove_dir_plain(path)
                        }
                    } else {
                        remove_dir_plain(path)
                    }
                };
                let mut result = result;
                let mut queued = 0u64;
                let mut queue_denied = false;
                if result.is_err() && force {
                    // Locked right now: hand the tree to the kernel's
                    // delete-on-reboot queue. This is what makes a forced
                    // uninstall actually finish after the next restart.
                    // MOVEFILE_DELAY_UNTIL_REBOOT writes
                    // HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\PendingFileRenameOperations,
                    // so without elevation every entry is refused and the tree
                    // simply stays put - say that instead of promising a reboot
                    // that would change nothing.
                    queued = schedule_tree(path);
                    if queued > 0 {
                        result = Ok(target.bytes);
                    } else {
                        queue_denied = true;
                    }
                }
                if let Ok(n) = &result {
                    if queued == 0 {
                        bytes_reclaimed += *n;
                    }
                }
                if queued > 0 {
                    queued_reboot += 1;
                    reboot_required = true;
                }
                let status = if queued > 0 {
                    "queued".to_string()
                } else {
                    match &result {
                        Ok(_) => "ok".to_string(),
                        Err(e) => {
                            // Only a locked file earns the "reboot to finish" badge.
                            // Access-denied means the process lacks rights; telling the
                            // user to reboot would send them in circles.
                            let low = e.to_lowercase();
                            let locked = low.contains("being used")
                                || low.contains("in use")
                                || low.contains("sharing");
                            if locked && !queue_denied {
                                reboot_required = true;
                            }
                            if low.contains("denied") {
                                "blocked".to_string()
                            } else {
                                "failed".to_string()
                            }
                        }
                    }
                };
                let detail = if queued > 0 {
                    format!("locked now - {} items queued for deletion at reboot", queued)
                } else {
                    match &result {
                        Ok(n) => format!("{} files, {} bytes reclaimed", target.files, n),
                        Err(e) => {
                            let mut text: String = e.chars().take(160).collect();
                            if queue_denied {
                                text.push_str(
                                    " - file is locked and must be closed; queueing deletion for the next reboot needs administrator rights",
                                );
                            }
                            text
                        }
                    }
                };                record(crate::model::StepResult { status, detail, ..base }, index);
            }
        }
    }

    // Dry runs never delete anything, so report the mass the plan would take
    // out. In a real run every number must come from an actual deletion - else
    // a failed removal still claims gigabytes "reclaimed".
    if bytes_reclaimed == 0 && ctx.opts.dry_run {
        bytes_reclaimed = targets.iter().filter(|t| t.exists).map(|t| t.bytes).sum();
    }

    // Verification: the honest answer to "did it actually go away?".
    // A removal that reports success while the entry is still installed is the
    // one failure users notice, so re-read the registry and the install
    // folder instead of trusting our own steps.
    let mut residue: Vec<String> = Vec::new();
    if !ctx.opts.dry_run {
        for t in targets {
            if t.kind == "registry" || t.kind == "service" || t.kind == "task" {
                continue;
            }
            if std::path::Path::new(&t.path).exists() {
                residue.push(t.path.clone());
            }
        }
        if crate::registry::key_exists(&ctx.app.hive, &ctx.app.key_path) {
            residue.push(format!("{}\\{}", ctx.app.hive, ctx.app.key_path));
        }
    }
    let still_installed = !ctx.opts.dry_run
        && (crate::registry::key_exists(&ctx.app.hive, &ctx.app.key_path)
            || ctx
                .app
                .install_location
                .as_ref()
                .map(|p| std::path::Path::new(p).exists())
                .unwrap_or(false));

    crate::model::RemoveReport {
        app_name: ctx.app.name.clone(),
        steps,
        failed,
        ok,
        bytes_reclaimed,
        duration_ms: started.elapsed().as_millis() as u64,
        elevated: crate::win::is_elevated(),
        reboot_required,
        blocked,
        skipped,
        still_installed,
        residue,
        queued_reboot,
        restore_point,
        forced: force,
        dry_run: ctx.opts.dry_run,
    }
}
pub fn free_bytes() -> u64 {
    unsafe {
        use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
        let w = crate::win::wide(std::ffi::OsStr::new("C:\\"));
        let mut free = 0u64;
        let _ = GetDiskFreeSpaceExW(windows::core::PCWSTR(w.as_ptr()), Some(&mut free), None, None);
        free
    }
}