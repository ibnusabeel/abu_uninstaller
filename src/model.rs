use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AppEntry {
    pub id: String,
    pub name: String,
    pub version: Option<String>,
    pub publisher: Option<String>,
    pub install_location: Option<String>,
    pub uninstall_string: Option<String>,
    pub quiet_uninstall_string: Option<String>,
    pub display_icon: Option<String>,
    pub estimated_size_kb: Option<u64>,
    pub install_date: Option<String>,
    pub hive: String,
    pub key_name: String,
    pub key_path: String,
    pub scope: String,
    pub arch: String,
    pub system_component: bool,
    pub is_msi: bool,
    pub product_code: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Target {
    pub id: String,
    pub kind: String,
    pub label: String,
    pub path: String,
    pub detail: String,
    pub bytes: u64,
    pub files: u64,
    pub exists: bool,
    pub risk: String,
    /// Which registry view a registry target lives in: "x64", "x86" or "" for
    /// filesystem targets. Needed because the same key name can exist in both
    /// views, and opening the wrong one fails with os error 2.
    #[serde(default)]
    pub arch: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct ScanResult {
    pub targets: Vec<Target>,
    pub total_bytes: u64,
    pub total_files: u64,
    pub warnings: Vec<String>,
    pub elapsed_ms: u64,
    pub processes: Vec<ProcHit>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ProcHit {
    pub pid: u32,
    pub name: String,
    pub path: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct RemoveOptions {
    pub run_uninstaller: bool,
    pub kill_processes: bool,
    pub secure_erase: bool,
    pub recycle_bin: bool,
    pub wipe_registry: bool,
    pub dry_run: bool,
    /// Forced uninstall: skip the vendor uninstaller entirely, remove every
    /// trace in every hive/view, and queue locked files for deletion at the
    /// next reboot instead of giving up on them.
    #[serde(default)]
    pub force: bool,
    /// Create a Windows System Restore checkpoint before touching anything.
    #[serde(default)]
    pub create_restore_point: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct StepResult {
    pub target_id: String,
    pub kind: String,
    pub label: String,
    pub path: String,
    pub status: String,
    pub detail: String,
    pub bytes: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct RemoveReport {
    pub app_name: String,
    pub steps: Vec<StepResult>,
    pub failed: u64,
    pub ok: u64,
    pub bytes_reclaimed: u64,
    pub duration_ms: u64,
    pub elevated: bool,
    pub reboot_required: bool,
    /// Traces the process was not allowed to touch. Counted in `failed` too,
    /// but kept apart so the UI can say "relaunch elevated" instead of
    /// pretending the file was locked.
    #[serde(default)]
    pub blocked: u64,
    /// Traces deliberately left alone (dry run, or an option turned off).
    /// Without this the dry-run report reads "0 ok / 0 failed" and looks
    /// like the scan found nothing.
    #[serde(default)]
    pub skipped: u64,
    /// True when the uninstall entry (or the install folder) is still there
    /// after the removal. This is the field that answers "why is it still in
    /// the list?" - without it the UI had to guess.
    #[serde(default)]
    pub still_installed: bool,
    /// Paths that survived the removal. Empty on a clean run.
    #[serde(default)]
    pub residue: Vec<String>,
    /// Files that could not be deleted now and were handed to the kernel's
    /// delete-on-reboot queue.
    #[serde(default)]
    pub queued_reboot: u64,
    /// Result of the requested System Restore checkpoint ("created", "failed: ...").
    #[serde(default)]
    pub restore_point: Option<String>,
    /// The run used forced mode (vendor uninstaller bypassed).
    #[serde(default)]
    pub forced: bool,
    /// True when the run was a dry-run simulation (nothing deleted).
    #[serde(default)]
    pub dry_run: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct VerifyResult {
    pub key_present: bool,
    pub install_dir_present: bool,
    pub residue: Vec<String>,
    pub processes: Vec<ProcHit>,
}

/// An uninstall entry whose program is already gone from disk: the ghost rows
/// that pile up in Apps & Features and that nothing else cleans.
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct GhostEntry {
    pub id: String,
    pub name: String,
    pub hive: String,
    pub arch: String,
    pub key_path: String,
    pub reason: String,
    pub install_location: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SysInfo {
    pub elevated: bool,
    pub os: String,
    pub host: String,
    pub user: String,
    pub total_apps: u64,
    pub free_bytes: u64,
    pub engine_version: String,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub index: u64,
    pub total: u64,
    pub label: String,
    pub path: String,
    pub status: String,
    pub detail: String,
    pub bytes: u64,
    pub bytes_done: u64,
}