//! Headless CLI mode: `AbuUninstaller.exe --cli <command>`
//!
//! Same engine as the GUI, no WebView needed. Useful for scripted cleanups
//! and for verifying deletion behaviour without a display.

use crate::model::{RemoveOptions, Target};
use crate::{procs, registry, scanner, startup};

pub fn run(args: &[String]) -> i32 {
    let cmd = args.first().map(|s| s.as_str()).unwrap_or("help");
    let rest: Vec<String> = args.iter().skip(1).cloned().collect();
    match cmd {
        "list" => cmd_list(),
        "scan" => cmd_scan(&rest, false),
        "remove" => cmd_remove(&rest),
        "ghosts" => cmd_ghosts(),
        "startup" => cmd_startup(&rest),
        "procs" => cmd_procs(&rest),
        "kill" => cmd_kill(&rest),
        "suspend" => cmd_suspend(&rest),
        "install" => crate::install::run_silent("install", &scope_arg(&rest)),
        "uninstall" => crate::install::run_silent("uninstall", &scope_arg(&rest)),
        _ => {
            out("Abu Uninstaller 2.0.1 - headless mode");
            out("");
            out("  AbuUninstaller --cli list                    list installed programs");
            out("  AbuUninstaller --cli scan <query>            show every trace of a program");
            out("  AbuUninstaller --cli remove <query> [flags]  simulate a removal (dry run)");
            out("  AbuUninstaller --cli ghosts                  list broken/ghost uninstall keys");
            out("  AbuUninstaller --cli startup [filter]        list Windows startup programs");
            out("  AbuUninstaller --cli procs [filter]          list running processes");
            out("  AbuUninstaller --cli kill <pid> [--tree]     terminate a process (or its tree)");
            out("  AbuUninstaller --cli suspend <pid> [--resume] freeze or thaw a process");
            out("  AbuUninstaller --cli install [--scope user|machine]    install this program");
            out("  AbuUninstaller --cli uninstall [--scope user|machine]  remove this program");
            out("");
            out("top-level (no --cli needed):");
            out("  AbuUninstaller --install [--silent] [--scope user|machine]     run the setup window");
            out("  AbuUninstaller --uninstall [--silent] [--scope user|machine]   remove this program");
            out("  --no-elevate    do not ask for administrator rights at startup");
            out("");
            out("flags for remove:");
            out("  --execute       actually delete (default is dry run)");
            out("  --no-recycle    shred instead of moving to the recycle bin");
            out("  --keep-registry do not touch registry keys");
            out("  --no-uninstaller do not run the vendor uninstaller");
            out("  --keep-processes do not terminate running processes");
            0
        }
    }
}

/// Reads --scope user|machine (or --scope=user) out of a command arguments
/// list; anything else falls back to "auto", which the installer resolves from
/// the current elevation state.
fn scope_arg(rest: &[String]) -> String {
    let mut it = rest.iter();
    while let Some(a) = it.next() {
        if let Some(v) = a.strip_prefix("--scope=") {
            return v.to_string();
        }
        if a == "--scope" {
            if let Some(v) = it.next() {
                return v.clone();
            }
        }
    }
    "auto".to_string()
}

fn out(s: &str) {
    println!("{s}");
    crate::boot::log(s);
}

fn divider() {
    out("--------------------------------------------------------------");
}

fn cmd_list() -> i32 {
    let apps = registry::enumerate();
    out(&format!("{} installed programs", apps.len()));
    divider();
    for (i, a) in apps.iter().enumerate() {
        out(&format!(
            "{:>4}  {}  [{}]  {}",
            i + 1,
            a.name,
            a.version.as_deref().unwrap_or("-"),
            a.scope
        ));
    }
    0
}

fn find(query: &str) -> Option<crate::model::AppEntry> {
    let q = query.to_lowercase();
    let apps = registry::enumerate();
    apps.iter()
        .find(|a| a.name.to_lowercase() == q)
        .or_else(|| apps.iter().find(|a| a.name.to_lowercase().contains(&q)))
        .cloned()
}

fn describe(t: &Target) {
    out(&format!(
        "  [{}] {:<22} {}  ({} bytes, {} files)",
        if t.exists { "x" } else { " " },
        t.kind.to_uppercase(),
        t.path,
        t.bytes,
        t.files
    ));
}

fn cmd_scan(rest: &[String], quiet: bool) -> i32 {
    let query = rest.join(" ");
    let query = query.trim();
    if query.is_empty() {
        out("usage: AbuUninstaller --cli scan <query>");
        return 2;
    }
    let Some(app) = find(query) else {
        out(&format!("no installed program matches \"{query}\""));
        return 1;
    };
    if !quiet {
        out(&format!("PROGRAM   {}", app.name));
        out(&format!("VERSION   {}", app.version.as_deref().unwrap_or("-")));
        out(&format!("PUBLISHER {}", app.publisher.as_deref().unwrap_or("-")));
        out(&format!("REGISTRY  {} \\ {}\\{}", app.hive, app.key_path, app.key_name));
        divider();
    }
    let scan = scanner::scan(&app);
    out(&format!(
        "{} traces, {} bytes, {} files, {} ms",
        scan.targets.len(),
        scan.total_bytes,
        scan.total_files,
        scan.elapsed_ms
    ));
    for t in &scan.targets {
        describe(t);
    }
    for w in &scan.warnings {
        out(&format!("  ! {w}"));
    }
    0
}

fn cmd_remove(rest: &[String]) -> i32 {
    let flags: Vec<String> = rest.iter().filter(|s| s.starts_with("--")).cloned().collect();
    let words: Vec<String> = rest.iter().filter(|s| !s.starts_with("--")).cloned().collect();
    let query = words.join(" ");
    let query = query.trim();
    if query.is_empty() {
        out("usage: AbuUninstaller --cli remove <query> [--execute] [--force] [--restore] [--no-recycle] [--keep-registry] [--no-uninstaller] [--keep-processes]");
        return 2;
    }
    let Some(app) = find(query) else {
        out(&format!("no installed program matches \"{query}\""));
        return 1;
    };
    let execute = flags.iter().any(|f| f == "--execute");
    let opts = RemoveOptions {
        run_uninstaller: !flags.iter().any(|f| f == "--no-uninstaller"),
        kill_processes: !flags.iter().any(|f| f == "--keep-processes"),
        secure_erase: flags.iter().any(|f| f == "--no-recycle"),
        recycle_bin: !flags.iter().any(|f| f == "--no-recycle"),
        wipe_registry: !flags.iter().any(|f| f == "--keep-registry"),
        dry_run: !execute,
        force: flags.iter().any(|f| f == "--force"),
        create_restore_point: flags.iter().any(|f| f == "--restore"),
    };

    out(&format!("PROGRAM   {}", app.name));
    out(&format!("MODE      {}", if execute { if flags.iter().any(|f| f == "--force") { "EXECUTE (FORCED)" } else { "EXECUTE" } } else { "DRY RUN" }));
    divider();
    let scan = scanner::scan(&app);
    out(&format!(
        "{} traces, {} bytes queued",
        scan.targets.len(),
        scan.total_bytes
    ));
    divider();

    let emit = |p: crate::model::Progress| {
        out(&format!(
            "{:>3}/{:<3} {:<10} {} :: {} {}",
            p.index,
            p.total,
            p.status.to_uppercase(),
            p.label.to_uppercase(),
            p.path,
            p.detail
        ));
    };
    let ctx = scanner::RemoveCtx {
        app: &app,
        opts: &opts,
        emit: &emit,
    };
    let report = scanner::remove(&scan.targets, &ctx);

    divider();
    out(&format!("ok        {}", report.ok));
    out(&format!("failed    {}", report.failed));
    out(&format!("skipped   {}", report.skipped));
    if report.blocked > 0 {
        out(&format!("blocked   {}", report.blocked));
        out("hint      relaunch elevated to reach the remaining traces");
    }
    out(&format!("reclaimed {} bytes", report.bytes_reclaimed));
    out(&format!("elapsed   {} ms", report.duration_ms));
    out(&format!("elevated  {}", report.elevated));
    out(&format!("reboot    {}", report.reboot_required));
    if report.failed > 0 { 1 } else { 0 }
}

fn cmd_ghosts() -> i32 {
    let list = registry::ghosts();
    out(&format!("{} ghost uninstall entries", list.len()));
    divider();
    for (i, g) in list.iter().enumerate() {
        out(&format!(
            "{:>4}  {}  [{}\\{} ({})]  {}",
            i + 1,
            g.name,
            g.hive,
            g.key_path,
            g.arch,
            g.reason
        ));
    }
    0
}

fn cmd_startup(rest: &[String]) -> i32 {
    let filter = rest.join(" ").trim().to_lowercase();
    let entries: Vec<startup::StartupEntry> = startup::list()
        .into_iter()
        .filter(|e| {
            filter.is_empty()
                || e.name.to_lowercase().contains(&filter)
                || e.command.to_lowercase().contains(&filter)
                || e.scope.to_lowercase().contains(&filter)
        })
        .collect();
    out(&format!("{} startup entries", entries.len()));
    divider();
    for (i, e) in entries.iter().enumerate() {
        out(&format!(
            "{:>4}  [{:<8}]  [{:<7}]  {:<28}  {}",
            i + 1,
            if e.enabled { "ENABLED" } else { "DISABLED" },
            e.scope,
            e.name,
            e.command
        ));
    }
    0
}
fn fmt_mem(n: u64) -> String {
    let mut v = n as f64;
    let mut unit = "B";
    for u in ["KB", "MB", "GB", "TB"] {
        if v < 1024.0 {
            break;
        }
        v /= 1024.0;
        unit = u;
    }
    if unit == "B" {
        format!("{n} B")
    } else {
        format!("{v:.1} {unit}")
    }
}

fn cmd_procs(rest: &[String]) -> i32 {
    let filter = rest.join(" ").trim().to_lowercase();
    let first = procs::list();
    let stamp = std::time::Instant::now();
    std::thread::sleep(std::time::Duration::from_millis(400));
    let second = procs::list();
    let wall = stamp.elapsed().as_millis().max(1) as f64;
    let mut cpu_by_pid = std::collections::HashMap::new();
    for p in &second {
        if let Some(prev) = first.iter().find(|q| q.pid == p.pid) {
            let d = p.cpu_ms.saturating_sub(prev.cpu_ms) as f64;
            cpu_by_pid.insert(p.pid, (d / wall * 100.0).min(999.0));
        }
    }
    let rows: Vec<&procs::ProcInfo> = second
        .iter()
        .filter(|p| {
            filter.is_empty()
                || p.name.to_lowercase().contains(&filter)
                || p.path.to_lowercase().contains(&filter)
                || p.pid.to_string() == filter
        })
        .collect();
    out(&format!("{} running processes", rows.len()));
    divider();
    out(&format!("{:>7}  {:>6}  {:>10}  {:>4}  {:<28}  PATH", "PID", "CPU%", "MEMORY", "THR", "NAME"));
    let mut total = 0u64;
    for p in &rows {
        total += p.mem_bytes;
        let cpu = cpu_by_pid.get(&p.pid).copied().unwrap_or(0.0);
        let name = if p.critical {
            format!("{} [critical]", p.name)
        } else {
            p.name.clone()
        };
        out(&format!(
            "{:>7}  {:>6.1}  {:>10}  {:>4}  {:<28}  {}",
            p.pid,
            cpu,
            fmt_mem(p.mem_bytes),
            p.threads,
            name,
            p.path
        ));
    }
    divider();
    out(&format!("working set total {}", fmt_mem(total)));
    0
}

fn cmd_kill(rest: &[String]) -> i32 {
    let tree = rest.iter().any(|f| f == "--tree");
    let pid: Option<u32> = rest
        .iter()
        .find(|s| !s.starts_with("--"))
        .and_then(|s| s.parse().ok());
    let Some(pid) = pid else {
        out("usage: AbuUninstaller --cli kill <pid> [--tree]");
        return 2;
    };
    match procs::kill(pid, tree) {
        Ok(killed) => {
            out(&format!("killed {} process(es): {:?}", killed.len(), killed));
            0
        }
        Err(e) => {
            out(&format!("kill failed: {e}"));
            1
        }
    }
}

fn cmd_suspend(rest: &[String]) -> i32 {
    let resume = rest.iter().any(|f| f == "--resume");
    let pid: Option<u32> = rest
        .iter()
        .find(|s| !s.starts_with("--"))
        .and_then(|s| s.parse().ok());
    let Some(pid) = pid else {
        out("usage: AbuUninstaller --cli suspend <pid> [--resume]");
        return 2;
    };
    match procs::suspend(pid, !resume) {
        Ok(()) => {
            out(if resume { "resumed" } else { "suspended" });
            0
        }
        Err(e) => {
            out(&format!("suspend failed: {e}"));
            1
        }
    }
}
