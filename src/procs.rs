//! Live process enumeration, termination and suspension for the Process tab.
//!
//! Everything here is read-only except kill and suspend, and both refuse to
//! touch the kernel, this process, or the handful of session-critical images
//! that would take the desktop down with them.

use serde::Serialize;

use windows::core::{PCSTR, PCWSTR};
use windows::Win32::Foundation::{CloseHandle, FILETIME, HANDLE};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::ProcessStatus::{GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS};
use windows::Win32::System::Threading::{
    GetProcessHandleCount, GetProcessTimes, OpenProcess, PROCESS_ACCESS_RIGHTS,
    PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_TERMINATE,
};

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ProcInfo {
    pub pid: u32,
    pub ppid: u32,
    pub name: String,
    pub path: String,
    pub mem_bytes: u64,
    pub cpu_ms: u64,
    // FILETIME ticks are sent as a string to preserve the full 64-bit value in JS.
    pub created_at_ticks: Option<String>,
    pub threads: u32,
    pub handles: u32,
    pub critical: bool,
    pub self_host: bool,
}

/// Images whose termination takes Windows down with them. A process manager
/// should still list them, but never kill them from a convenience button.
const PROTECTED: [&str; 9] = [
    "system",
    "registry",
    "smss.exe",
    "csrss.exe",
    "wininit.exe",
    "winlogon.exe",
    "services.exe",
    "lsass.exe",
    "memcompression",
];

fn is_protected(name: &str) -> bool {
    let low = name.to_lowercase();
    PROTECTED.iter().any(|p| low == *p)
}

fn filetime_ms(ft: FILETIME) -> u64 {
    (((ft.dwHighDateTime as u64) << 32) | ft.dwLowDateTime as u64) / 10_000
}

fn exe_name(entry: &PROCESSENTRY32W) -> String {
    entry
        .szExeFile
        .iter()
        .take_while(|c| **c != 0)
        .map(|c| char::from_u32(*c as u32).unwrap_or('?'))
        .collect()
}
/// One snapshot of every process on the box, with memory and CPU totals.
pub fn list() -> Vec<ProcInfo> {
    let mut out = Vec::new();
    let me = std::process::id();
    unsafe {
        let snap = match CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) {
            Ok(h) => h,
            Err(_) => return out,
        };
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        if Process32FirstW(snap, &mut entry).is_ok() {
            loop {
                let pid = entry.th32ProcessID;
                if pid != 0 {
                    let name = exe_name(&entry);
                    let mut info = ProcInfo {
                        pid,
                        ppid: entry.th32ParentProcessID,
                        name: name.clone(),
                        path: String::new(),
                        mem_bytes: 0,
                        cpu_ms: 0,
                        created_at_ticks: None,
                        threads: entry.cntThreads,
                        handles: 0,
                        critical: is_protected(&name),
                        self_host: pid == me,
                    };
                    fill(&mut info);
                    out.push(info);
                }
                if Process32NextW(snap, &mut entry).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snap);
    }
    out.sort_by(|a, b| {
        b.mem_bytes
            .cmp(&a.mem_bytes)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    out
}

fn fill(info: &mut ProcInfo) {
    unsafe {
        let h = match OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, info.pid) {
            Ok(h) => h,
            Err(_) => return,
        };
        if let Some(p) = crate::win::process_image(info.pid) {
            info.path = p.to_string_lossy().to_string();
        }
        let mut pmc = PROCESS_MEMORY_COUNTERS::default();
        let cb = std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32;
        if GetProcessMemoryInfo(h, &mut pmc, cb).is_ok() {
            info.mem_bytes = pmc.WorkingSetSize as u64;
        }
        let mut created = FILETIME::default();
        let mut exited = FILETIME::default();
        let mut kernel = FILETIME::default();
        let mut user = FILETIME::default();
        if GetProcessTimes(h, &mut created, &mut exited, &mut kernel, &mut user).is_ok() {
            info.cpu_ms = filetime_ms(kernel) + filetime_ms(user);
            let created_ticks = ((created.dwHighDateTime as u64) << 32) | created.dwLowDateTime as u64;
            info.created_at_ticks = Some(created_ticks.to_string());
        }
        let mut handles = 0u32;
        if GetProcessHandleCount(h, &mut handles).is_ok() {
            info.handles = handles;
        }
        let _ = CloseHandle(h);
    }
}

/// Every descendant of root, children before their parent.
pub fn descendants(all: &[ProcInfo], root: u32) -> Vec<u32> {
    let mut found: Vec<u32> = Vec::new();
    let mut frontier = vec![root];
    while let Some(parent) = frontier.pop() {
        for p in all.iter().filter(|p| p.ppid == parent) {
            if !found.contains(&p.pid) && p.pid != root {
                found.push(p.pid);
                frontier.push(p.pid);
            }
        }
    }
    found
}
fn reason_blocked(pid: u32, name: &str) -> Option<String> {
    if pid <= 4 {
        return Some(String::from("pid 4 and below belong to the kernel"));
    }
    if pid == std::process::id() {
        return Some(String::from("refusing to kill Abu Uninstaller itself"));
    }
    if is_protected(name) {
        return Some(format!("{name} is critical to Windows and cannot be killed"));
    }
    None
}

fn terminate(pid: u32) -> Result<(), String> {
    unsafe {
        let h = OpenProcess(PROCESS_TERMINATE, false, pid)
            .map_err(|e| format!("open pid {pid}: {e}"))?;
        let res = match windows::Win32::System::Threading::TerminateProcess(h, 1) {
            Ok(()) => Ok(()),
            Err(e) => Err(format!("terminate pid {pid}: {e}")),
        };
        let _ = CloseHandle(h);
        res
    }
}

/// Kill one process, or the whole tree under it. Children die first so nothing
/// gets orphaned and immediately re-spawned by its own parent.
pub fn kill(pid: u32, tree: bool) -> Result<Vec<u32>, String> {
    let all = list();
    let name = all
        .iter()
        .find(|p| p.pid == pid)
        .map(|p| p.name.clone())
        .unwrap_or_default();
    if let Some(why) = reason_blocked(pid, &name) {
        return Err(why);
    }
    let mut killed = Vec::new();
    let mut errors = Vec::new();
    if tree {
        let mut kids = descendants(&all, pid);
        kids.reverse();
        for kid in kids {
            let kid_name = all
                .iter()
                .find(|p| p.pid == kid)
                .map(|p| p.name.clone())
                .unwrap_or_default();
            if reason_blocked(kid, &kid_name).is_some() {
                continue;
            }
            match terminate(kid) {
                Ok(()) => killed.push(kid),
                Err(e) => errors.push(e),
            }
        }
    }
    match terminate(pid) {
        Ok(()) => killed.push(pid),
        Err(e) => errors.push(e),
    }
    if killed.is_empty() && !errors.is_empty() {
        return Err(errors.join("; "));
    }
    if !errors.is_empty() {
        return Err(format!("killed {} but: {}", killed.len(), errors.join("; ")));
    }
    Ok(killed)
}

type NtFn = unsafe extern "system" fn(HANDLE) -> i32;

fn nt_call(proc_name: &str) -> Option<NtFn> {
    use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};
    unsafe {
        let mut ntdll: Vec<u16> = "ntdll.dll".encode_utf16().collect();
        ntdll.push(0);
        let module = LoadLibraryW(PCWSTR(ntdll.as_ptr())).ok()?;
        let mut raw: Vec<u8> = proc_name.bytes().collect();
        raw.push(0);
        let addr = GetProcAddress(module, PCSTR(raw.as_ptr()))?;
        Some(std::mem::transmute(addr))
    }
}

fn thread_action(pid: u32, suspend: bool) -> Result<usize, String> {
    use windows::Win32::System::Diagnostics::ToolHelp::{
        Thread32First, Thread32Next, TH32CS_SNAPTHREAD, THREADENTRY32,
    };
    use windows::Win32::System::Threading::{
        OpenThread, ResumeThread, SuspendThread, THREAD_SUSPEND_RESUME,
    };
    let mut touched = 0usize;
    let mut last_err = String::new();
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0)
            .map_err(|e| format!("thread snapshot: {e}"))?;
        let mut entry = THREADENTRY32 {
            dwSize: std::mem::size_of::<THREADENTRY32>() as u32,
            ..Default::default()
        };
        if Thread32First(snap, &mut entry).is_ok() {
            loop {
                if entry.th32OwnerProcessID == pid {
                    match OpenThread(THREAD_SUSPEND_RESUME, false, entry.th32ThreadID) {
                        Ok(th) => {
                            if suspend {
                                if SuspendThread(th) != u32::MAX {
                                    touched += 1;
                                }
                            } else {
                                let mut guard = 0;
                                while ResumeThread(th) > 0 && guard < 16 {
                                    guard += 1;
                                }
                                touched += 1;
                            }
                            let _ = CloseHandle(th);
                        }
                        Err(e) => last_err = format!("thread {}: {e}", entry.th32ThreadID),
                    }
                }
                if Thread32Next(snap, &mut entry).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snap);
    }
    if touched == 0 {
        return Err(if last_err.is_empty() {
            String::from("no thread could be opened")
        } else {
            last_err
        });
    }
    Ok(touched)
}

/// Freeze or thaw a process without killing it: the difference between
/// stopping something from touching your files and destroying it.
///
/// Two routes because a hardened token can hold PROCESS_SUSPEND_RESUME back
/// while still allowing per-thread suspension: ntdll first, then every thread.
pub fn suspend(pid: u32, on: bool) -> Result<(), String> {
    const SUSPEND_RESUME: PROCESS_ACCESS_RIGHTS = PROCESS_ACCESS_RIGHTS(0x0800);
    let all = list();
    let name = all
        .iter()
        .find(|p| p.pid == pid)
        .map(|p| p.name.clone())
        .unwrap_or_default();
    if pid <= 4 {
        return Err(String::from("pid 4 and below belong to the kernel"));
    }
    if pid == std::process::id() {
        return Err(String::from("refusing to freeze Abu Uninstaller itself"));
    }
    if is_protected(&name) {
        return Err(format!("{name} is critical to Windows"));
    }
    let entry = if on { "NtSuspendProcess" } else { "NtResumeProcess" };
    let mut first_err = String::new();
    if let Some(call) = nt_call(entry) {
        unsafe {
            match OpenProcess(SUSPEND_RESUME, false, pid) {
                Ok(h) => {
                    let status = call(h);
                    let _ = CloseHandle(h);
                    if status >= 0 {
                        return Ok(());
                    }
                    first_err = format!("nt status 0x{:08X}", status as u32);
                }
                Err(e) => first_err = format!("{e}"),
            }
        }
    }
    match thread_action(pid, on) {
        Ok(_) => Ok(()),
        Err(e) => Err(format!("process-wide failed ({first_err}); {e}")),
    }
}
