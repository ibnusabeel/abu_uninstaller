"use strict";

const TAURI = window.__TAURI__;
const invoke = (cmd, args) => TAURI.core.invoke(cmd, args);
const appWindow = TAURI.window.getCurrentWindow();

// ---------------------------------------------------------------- state
const state = {
  apps: [],
  filtered: [],
  selectedId: null,
  scan: null,
  targets: [],
  chosen: new Set(),
  running: false,
  sort: "name",
  scopeFilter: "all",
  traceFilter: "all",
  batchMode: false,
  batchIds: new Set(),
  lastReport: null,
  lastAppName: "",
  lastDryRun: false,
  icons: {},
  iconRequested: new Set(),
};

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------- helpers
const INV = String.fromCharCode(92);

function fmtBytes(n) {
  n = Number(n) || 0;
  if (n < 1024) return n + " B";
  const u = ["KB", "MB", "GB", "TB"];
  let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
  return (n >= 100 ? n.toFixed(0) : n.toFixed(n >= 10 ? 1 : 2)) + " " + u[i];
}

function fmtNum(n) {
  return (Number(n) || 0).toLocaleString("en-US");
}

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function stamp() {
  const d = new Date();
  const p = (n, w) => String(n).padStart(w || 2, "0");
  return p(d.getHours()) + ":" + p(d.getMinutes()) + ":" + p(d.getSeconds()) + "." + p(d.getMilliseconds(), 3);
}

let toastTimer = null;
function showToast(msg, kind) {
  const el = $("toast");
  if (!el) return;
  el.textContent = msg;
  el.className = "toast" + (kind ? " " + kind : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add("hidden"), 3200);
}

function loadPref(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v == null ? fallback : v;
  } catch (_) {
    return fallback;
  }
}

function savePref(key, val) {
  try { localStorage.setItem(key, String(val)); } catch (_) {}
}

function restorePreferences() {
  const savedSort = loadPref("abu.sort", "name");
  const sel = $("sortSel");
  if (sel && Array.from(sel.options || []).some((o) => o.value === savedSort)) {
    state.sort = savedSort;
    sel.value = savedSort;
  }
  const optIds = ["optUninstaller", "optKill", "optSecure", "optRegistry", "optRecycle", "optRestore"];
  optIds.forEach((id) => {
    const el = $(id);
    const saved = loadPref("abu." + id, null);
    if (el && saved !== null) el.checked = saved === "1";
  });
}

// ---------------------------------------------------------------- boot
async function refreshSysInfo() {
  try {
    const info = await invoke("sys_info");
    $("sysHost").textContent = info.host || "—";
    $("sysUser").textContent = info.user || "—";
    $("sysFree").textContent = fmtBytes(info.freeBytes);
    setElevated(info.elevated);
  } catch (e) {
    console.error(e);
  }
}

async function boot() {
  restorePreferences();
  await refreshSysInfo();
  await loadApps(false);
}

function setElevated(flag) {
  const badge = $("elevBadge");
  badge.classList.toggle("on", !!flag);
  $("elevText").textContent = flag ? "ADMIN" : "USER";
  badge.title = flag
    ? "Running elevated — full registry and service access"
    : "Not elevated — click to relaunch as administrator";
}

function clearSelection() {
  state.selectedId = null;
  state.scan = null;
  state.targets = [];
  state.chosen = new Set();
  state.traceFilter = "all";
  $("verify").classList.add("hidden");
  $("stageApp").classList.add("hidden");
  $("stageEmpty").classList.remove("hidden");
  updateSelInfo();
}

async function loadApps(refresh) {
  const cmd = refresh ? "refresh_apps" : "list_apps";
  $("appCount").textContent = refresh ? "scanning…" : "0 targets";
  try {
    const res = await invoke(cmd);
    state.apps = Array.isArray(res) ? res : [];
  } catch (e) {
    console.error(e);
    state.apps = [];
  }
  // Prune batch selection to only apps that still exist.
  if (state.batchIds.size > 0) {
    const valid = new Set(state.apps.map((a) => a.id));
    for (const id of Array.from(state.batchIds)) {
      if (!valid.has(id)) state.batchIds.delete(id);
    }
    syncBatchBar();
  }
  // If the selected app disappeared (e.g. uninstalled or ghost deleted) and no
  // removal overlay is blocking the stage, clear the stale detail panel.
  if (state.selectedId && !state.apps.some((a) => a.id === state.selectedId)) {
    const overlayHidden = $("overlay").classList.contains("hidden");
    if (overlayHidden && !state.running) {
      clearSelection();
    }
  }
  applyFilter();
}

function matchesScopeFilter(a) {
  switch (state.scopeFilter) {
    case "machine": return a.scope === "machine";
    case "user": return a.scope === "user";
    case "msi": return !!a.isMsi;
    case "large": return (Number(a.estimatedSizeKb) || 0) >= 100 * 1024;
    default: return true;
  }
}

function applyFilter() {
  const q = ($("search").value || "").trim().toLowerCase();
  state.filtered = state.apps.filter((a) => {
    if (!matchesScopeFilter(a)) return false;
    if (!q) return true;
    return (
      (a.name || "").toLowerCase().includes(q) ||
      (a.publisher || "").toLowerCase().includes(q) ||
      (a.installLocation || "").toLowerCase().includes(q)
    );
  });
  const countText = state.filtered.length === state.apps.length
    ? state.apps.length + " targets"
    : state.filtered.length + " / " + state.apps.length + " targets";
  $("appCount").textContent = countText;
  renderApps();
}

function sortApps(list) {
  const compareText = (a, b) => String(a || "").localeCompare(String(b || ""), undefined, { sensitivity: "base", numeric: true });
  const byName = (a, b) => compareText(a.name, b.name);
  const compareOptional = (a, b, compare, direction) => {
    const missingA = a == null || a === "";
    const missingB = b == null || b === "";
    if (missingA || missingB) return missingA === missingB ? 0 : missingA ? 1 : -1;
    return direction * compare(a, b);
  };
  const dateKey = (value) => {
    let date = String(value || "");
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) date = date.replace(/-/g, "");
    if (!/^\d{8}$/.test(date)) return null;
    const year = Number(date.slice(0, 4)), month = Number(date.slice(4, 6)), day = Number(date.slice(6, 8));
    const d = new Date(0);
    d.setUTCFullYear(year, month - 1, day);
    return year > 0 && d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day ? date : null;
  };
  const sizeKey = (value) => Number(value) > 0 && Number.isFinite(Number(value)) ? Number(value) : null;
  return list.slice().sort((a, b) => {
    let result = 0;
    switch (state.sort) {
      case "name-desc": result = -byName(a, b); break;
      case "publisher": result = compareOptional(a.publisher, b.publisher, compareText, 1); break;
      case "size": result = compareOptional(sizeKey(a.estimatedSizeKb), sizeKey(b.estimatedSizeKb), (x, y) => x - y, -1); break;
      case "size-asc": result = compareOptional(sizeKey(a.estimatedSizeKb), sizeKey(b.estimatedSizeKb), (x, y) => x - y, 1); break;
      case "date": result = compareOptional(dateKey(a.installDate), dateKey(b.installDate), compareText, -1); break;
      case "date-asc": result = compareOptional(dateKey(a.installDate), dateKey(b.installDate), compareText, 1); break;
      default: result = byName(a, b);
    }
    return result || byName(a, b);
  });
}

function appMonogram(name) {
  const s = String(name || "").trim();
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (/[A-Za-z0-9\u0E00-\u0E7F]/.test(ch)) return ch.toUpperCase();
  }
  return "▪";
}

function appIconInner(app) {
  const url = state.icons[app.id];
  if (url && url.startsWith("data:image/")) {
    return '<img src="' + url + '" alt="" draggable="false" />';
  }
  return esc(appMonogram(app.name));
}

function updateRenderedIcons(map) {
  if (!map || typeof map !== "object" || Array.isArray(map)) return;
  const list = $("appList");
  if (list && list.children) {
    for (let i = 0; i < list.children.length; i++) {
      const row = list.children[i];
      const id = row && row.dataset && row.dataset.id;
      if (id && map[id]) {
        const ico = row.querySelector && row.querySelector(".ai-ico");
        if (ico) {
          ico.classList.add("has-img");
          ico.innerHTML = '<img src="' + map[id] + '" alt="" draggable="false" />';
        }
      }
    }
  }
  if (state.selectedId && map[state.selectedId]) {
    const headIco = $("appHeadIcon");
    if (headIco) headIco.innerHTML = '<img src="' + map[state.selectedId] + '" alt="" draggable="false" />';
  }
}

function queueAppIcons(apps) {
  const missing = [];
  for (let i = 0; i < apps.length; i++) {
    const id = apps[i].id;
    if (id && !state.iconRequested.has(id)) {
      state.iconRequested.add(id);
      missing.push(id);
    }
  }
  if (!missing.length) return;
  const CHUNK = 45;
  (async () => {
    for (let i = 0; i < missing.length; i += CHUNK) {
      const batch = missing.slice(i, i + CHUNK);
      try {
        const res = await invoke("app_icons", { ids: batch });
        if (res && typeof res === "object" && !Array.isArray(res)) {
          Object.assign(state.icons, res);
          updateRenderedIcons(res);
        }
      } catch (_) {}
    }
  })();
}

function renderApps() {
  const list = $("appList");
  const frag = document.createDocumentFragment();
  const LIMIT = 400;
  const sorted = sortApps(state.filtered);
  const shown = sorted.slice(0, LIMIT);
  shown.forEach((a) => {
    const el = document.createElement("div");
    const checked = state.batchIds.has(a.id);
    el.className = "app-item" +
      (a.id === state.selectedId ? " active" : "") +
      (state.batchMode ? " batch-mode" : "") +
      (checked ? " batch-sel" : "");
    el.dataset.id = a.id;
    const sizeKb = Number(a.estimatedSizeKb) || 0;
    const right = [a.version ? "v" + a.version : "", sizeKb > 0 ? fmtBytes(sizeKb * 1024) : ""]
      .filter(Boolean).join(" · ");
    const chk = state.batchMode ? '<span class="app-chk" aria-hidden="true"></span>' : "";
    const hasImg = !!(state.icons[a.id] && state.icons[a.id].startsWith("data:image/"));
    el.innerHTML =
      chk +
      '<span class="ai-ico' + (hasImg ? " has-img" : "") + '" aria-hidden="true">' + appIconInner(a) + "</span>" +
      '<span class="ai-name">' + esc(a.name) + "</span>" +
      '<span class="ai-ver">' + esc(right) + "</span>" +
      '<span class="ai-pub">' + esc(a.publisher || "unknown publisher") + "</span>";
    el.addEventListener("click", () => {
      if (state.batchMode) toggleBatchItem(a.id);
      else selectApp(a.id);
    });
    frag.appendChild(el);
  });
  if (!sorted.length) {
    const empty = document.createElement("div");
    empty.className = "targets-empty";
    empty.textContent = "no installed programs match this filter";
    frag.appendChild(empty);
  } else if (sorted.length > LIMIT) {
    const more = document.createElement("div");
    more.className = "targets-empty";
    more.textContent = "+" + (sorted.length - LIMIT) + " more — refine the search";
    frag.appendChild(more);
  }
  list.innerHTML = "";
  list.appendChild(frag);
  queueAppIcons(shown);
}

// ---------------------------------------------------------------- batch mode
function toggleBatchMode(forceOff) {
  if (state.running) return;
  state.batchMode = forceOff ? false : !state.batchMode;
  if (!state.batchMode) state.batchIds.clear();
  $("batchBtn").classList.toggle("active", state.batchMode);
  $("batchBar").classList.toggle("hidden", !state.batchMode);
  syncBatchBar();
  renderApps();
}

function toggleBatchItem(id) {
  if (state.running) return;
  if (state.batchIds.has(id)) state.batchIds.delete(id);
  else state.batchIds.add(id);
  syncBatchBar();
  renderApps();
}

function syncBatchBar() {
  const n = state.batchIds.size;
  $("batchCount").textContent = n + " selected";
  const btn = $("batchRun");
  btn.disabled = n === 0 || state.running;
  btn.textContent = n > 0 ? "UNINSTALL " + n + " APP" + (n === 1 ? "" : "S") : "UNINSTALL SELECTED";
}

async function doBatchRemove() {
  if (state.running || state.batchIds.size === 0) return;
  const ids = Array.from(state.batchIds);
  const queue = ids.map((id) => state.apps.find((a) => a.id === id)).filter(Boolean);
  if (!queue.length) return;

  const opts = readOptions(false);
  state.running = true;
  state.lastDryRun = !!opts.dryRun;
  state.lastAppName = "Batch-" + queue.length + "-apps";
  $("removeBtn").disabled = true;
  $("scanBtn").disabled = true;
  syncBatchBar();

  $("overlay").classList.remove("hidden");
  document.querySelector(".ov-body").classList.remove("done", "fail");
  $("ovMark").classList.remove("warn");
  $("ovMark").innerHTML = "&#x2B22;";
  $("ovHeading").textContent = opts.dryRun ? "BATCH SIMULATION" : "BATCH REMOVING";
  $("ovTarget").textContent = queue.length + " programs queued";
  $("console").innerHTML = "";
  $("ovBytes").textContent = "0 B";
  $("ovCount").textContent = "0 / " + queue.length;
  $("ovFailed").textContent = "0";
  $("ovElapsed").textContent = "0.0s";
  $("ovPct").textContent = "0%";
  $("ovBar").style.width = "0%";
  $("ovClose").classList.add("hidden");
  $("ovExport").classList.add("hidden");

  overlay.startAt = Date.now();
  overlay.total = queue.length;
  overlay.done = 0;
  overlay.bytes = 0;
  overlay.failed = 0;

  logLine("work", "batch", (opts.dryRun ? "dry run — " : "") + "batch engine armed for " + queue.length + " program(s)");
  startShredder();
  overlay.timer = setInterval(tickClock, 100);

  let totalOk = 0;
  let totalFailed = 0;
  let totalSkipped = 0;
  let totalBytes = 0;
  let anyReboot = false;
  let lastElevated = false;

  for (let i = 0; i < queue.length; i++) {
    const app = queue[i];
    $("ovTarget").textContent = "[" + (i + 1) + "/" + queue.length + "] " + app.name;
    logLine("work", "app", "[" + (i + 1) + "/" + queue.length + "] scanning " + app.name);
    let scanRes = null;
    try {
      scanRes = await invoke("scan_app", { id: app.id });
    } catch (e) {
      totalFailed++;
      logLine("fail", "scan", app.name + " — " + String(e));
      continue;
    }
    const targets = (scanRes.targets || []).filter((t) => t.exists);
    if (!targets.length) {
      logLine("ok", "skip", app.name + " — no existing traces");
    } else {
      try {
        const rep = await invoke("run_removal", { id: app.id, options: opts, targets });
        totalOk += rep.ok || 0;
        totalFailed += rep.failed || 0;
        totalSkipped += rep.skipped || 0;
        totalBytes += rep.bytesReclaimed || 0;
        if (rep.rebootRequired) anyReboot = true;
        if (rep.elevated) lastElevated = true;
        logLine(rep.failed > 0 ? "warn" : "ok", "done",
          app.name + " → " + (opts.dryRun ? (rep.skipped + " simulated") : (rep.ok + " removed, " + fmtBytes(rep.bytesReclaimed))));
        if (!opts.dryRun) {
          state.batchIds.delete(app.id);
        }
      } catch (e) {
        totalFailed++;
        logLine("fail", "err", app.name + " — " + String(e));
      }
    }
    overlay.done = i + 1;
    overlay.bytes = totalBytes;
    overlay.failed = totalFailed;
    $("ovBytes").textContent = fmtBytes(totalBytes);
    $("ovCount").textContent = overlay.done + " / " + queue.length;
    $("ovFailed").textContent = totalFailed;
    const pct = Math.min(99, Math.round((overlay.done / queue.length) * 100));
    $("ovPct").textContent = pct + "%";
    $("ovBar").style.width = pct + "%";
  }

  clearInterval(overlay.timer);
  stopShredder();

  const summaryReport = {
    appName: queue.length + " programs (batch)",
    ok: totalOk,
    failed: totalFailed,
    skipped: totalSkipped,
    blocked: 0,
    bytesReclaimed: totalBytes,
    durationMs: Date.now() - overlay.startAt,
    elevated: lastElevated,
    rebootRequired: anyReboot,
    queuedReboot: 0,
    stillInstalled: false,
    dryRun: !!opts.dryRun,
  };
  finish(summaryReport, opts);
  state.lastReport = summaryReport;
  state.running = false;
  $("scanBtn").disabled = false;
  if (!opts.dryRun) {
    await loadApps(true);
    await refreshSysInfo();
    if (state.batchIds.size === 0) toggleBatchMode(true);
  }
  syncBatchBar();
  updateSelInfo();
}

// ---------------------------------------------------------------- selection
function selectApp(id) {
  if (state.running) return;
  state.selectedId = id;
  state.scan = null;
  state.targets = [];
  state.chosen = new Set();
  state.traceFilter = "all";
  syncTraceFilterPills();
  renderApps();
  const app = state.apps.find((a) => a.id === id);
  if (!app) return;

  $("verify").classList.add("hidden");
  $("stageEmpty").classList.add("hidden");
  $("stageApp").classList.remove("hidden");

  $("appName").textContent = app.name;
  const headIco = $("appHeadIcon");
  if (headIco) headIco.innerHTML = appIconInner(app);
  $("appScope").textContent =
    (app.scope === "machine" ? "machine-wide" : "per-user") + " · " + app.arch + " · " + app.hive + (app.isMsi ? " · MSI" : "");
  const bits = [];
  if (app.version) bits.push("v" + app.version);
  if (app.publisher) bits.push(app.publisher);
  if (app.installDate) bits.push("installed " + app.installDate);
  if (app.installLocation) bits.push(app.installLocation);
  $("appSub").textContent = bits.join("  ·  ") || "no metadata";

  $("revealBtn").disabled = !app.installLocation;
  $("regeditBtn").disabled = !app.keyPath;
  $("scanBtn").textContent = "SCAN TRACES";

  resetStats();
  $("targets").innerHTML = '<div class="targets-empty">Run a scan to map this application&rsquo;s footprint.</div>';
  updateSelInfo();
}

function resetStats() {
  $("statTraces").textContent = "0";
  $("statBytes").textContent = "0 B";
  $("statFiles").textContent = "0";
  $("statProcs").textContent = "0";
  $("statTime").textContent = "—";
  $("statTraces").classList.remove("hot");
  $("statBytes").classList.remove("hot");
  $("statProcs").classList.remove("hot");
}

// ---------------------------------------------------------------- scan
async function doScan() {
  if (!state.selectedId || state.running) return;
  const btn = $("scanBtn");
  btn.disabled = true;
  btn.textContent = "SCANNING…";
  btn.classList.add("scanning");
  $("targets").innerHTML = '<div class="targets-empty">walking the filesystem and registry…</div>';
  try {
    const res = await invoke("scan_app", { id: state.selectedId });
    state.scan = res;
    state.targets = res.targets || [];
    state.chosen = new Set(state.targets.filter((t) => t.exists).map((t) => t.id));
    renderTargets();
    applyStats(res);
  } catch (e) {
    $("targets").innerHTML = '<div class="targets-empty">scan failed: ' + esc(e) + "</div>";
  }
  btn.disabled = false;
  btn.textContent = "RESCAN TRACES";
  btn.classList.remove("scanning");
}

function applyStats(res) {
  $("statTraces").textContent = fmtNum(res.targets.length);
  $("statBytes").textContent = fmtBytes(res.totalBytes);
  $("statFiles").textContent = fmtNum(res.totalFiles);
  $("statProcs").textContent = fmtNum(res.processes.length);
  $("statTime").textContent = res.elapsedMs + " ms";
  $("statBytes").classList.toggle("hot", res.totalBytes > 1024 * 1024 * 1024);
  $("statProcs").classList.toggle("hot", res.processes.length > 0);
}

function kindHint(kind) {
  return { install: "installation", programs: "program files", userdata: "app data",
    cache: "cache", shortcut: "shortcut", registry: "registry", service: "service",
    task: "scheduled task" }[kind] || kind;
}

function traceGroup(kind) {
  if (kind === "registry") return "registry";
  if (kind === "service" || kind === "task") return "system";
  return "files";
}

function syncTraceFilterPills() {
  const host = $("traceFilters");
  if (!host) return;
  host.querySelectorAll(".pill").forEach((p) => {
    p.classList.toggle("active", p.dataset.kind === state.traceFilter);
  });
}

function visibleTargets() {
  if (state.traceFilter === "all") return state.targets;
  return state.targets.filter((t) => traceGroup(t.kind) === state.traceFilter);
}

function copyText(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => showToast("Copied path to clipboard", "ok")).catch(() => {});
  }
}

function renderTargets() {
  const host = $("targets");
  if (!state.targets.length) {
    host.innerHTML = '<div class="targets-empty">No traces found. The program may already be gone.</div>';
    updateSelInfo();
    return;
  }
  const rows = visibleTargets();
  if (!rows.length) {
    host.innerHTML = '<div class="targets-empty">No traces in this category.</div>';
    updateSelInfo();
    return;
  }
  const frag = document.createDocumentFragment();
  rows.forEach((t) => {
    const row = document.createElement("div");
    const on = state.chosen.has(t.id);
    row.className = "trow" + (on ? "" : " off");
    row.dataset.id = t.id;
    const size = t.bytes > 0 ? fmtBytes(t.bytes) : "";
    const sub = t.files > 0 ? fmtNum(t.files) + " files" : (t.kind === "service" || t.kind === "task" ? "system" : "");
    const canReveal = traceGroup(t.kind) === "files" && t.exists;
    row.innerHTML =
      '<span class="box"></span>' +
      '<div class="trow-main">' +
        '<div class="trow-label risk-' + esc(t.risk) + '">' + esc(t.label) + "  ·  " + esc(kindHint(t.kind)) + "</div>" +
        '<div class="trow-path" title="' + esc(t.path) + '">' + esc(t.path) + "</div>" +
        '<div class="trow-detail">' + esc(t.detail) + "</div>" +
      "</div>" +
      '<div class="trow-acts">' +
        (canReveal ? '<button class="tact" data-act="open" type="button" title="Reveal in Explorer">OPEN</button>' : "") +
        '<button class="tact" data-act="copy" type="button" title="Copy full path">COPY</button>' +
      "</div>" +
      '<div class="trow-size">' + esc(size) + "<small>" + esc(sub) + "</small></div>";
    row.addEventListener("click", (ev) => {
      const actBtn = ev.target && ev.target.closest ? ev.target.closest(".tact") : null;
      if (actBtn) {
        ev.stopPropagation();
        if (actBtn.dataset.act === "open") invoke("reveal_path", { path: t.path });
        else if (actBtn.dataset.act === "copy") copyText(t.path);
        return;
      }
      if (state.running) return;
      if (state.chosen.has(t.id)) state.chosen.delete(t.id);
      else state.chosen.add(t.id);
      row.classList.toggle("off");
      updateSelInfo();
    });
    frag.appendChild(row);
  });
  host.innerHTML = "";
  host.appendChild(frag);
  updateSelInfo();
}

function updateSelInfo() {
  let bytes = 0;
  state.targets.forEach((t) => { if (state.chosen.has(t.id)) bytes += t.bytes || 0; });
  $("selInfo").textContent = state.chosen.size + " trace" + (state.chosen.size === 1 ? "" : "s") + " selected";
  $("selBytes").textContent = fmtBytes(bytes);
  $("removeBtn").disabled = state.chosen.size === 0 || state.running;
}

// ---------------------------------------------------------------- removal
function readOptions(force) {
  return {
    runUninstaller: $("optUninstaller").checked,
    killProcesses: $("optKill").checked,
    secureErase: $("optSecure").checked && !$("optRecycle").checked,
    recycleBin: $("optRecycle").checked,
    wipeRegistry: $("optRegistry").checked,
    dryRun: $("optDry").checked,
    force: !!force,
    createRestorePoint: $("optRestore").checked,
  };
}

const overlay = {
  startAt: 0,
  total: 0,
  done: 0,
  bytes: 0,
  failed: 0,
  timer: null,
  raf: null,
  shredder: null,
};

async function doRemove(force) {
  if (state.running || state.chosen.size === 0) return;
  const app = state.apps.find((a) => a.id === state.selectedId);
  const removedId = state.selectedId;
  const targets = state.targets.filter((t) => state.chosen.has(t.id));
  const opts = readOptions(force);
  state.lastAppName = app ? app.name : "unknown";
  state.lastDryRun = !!opts.dryRun;

  state.running = true;
  $("removeBtn").disabled = true;
  $("scanBtn").disabled = true;

  $("overlay").classList.remove("hidden");
  $("ovBody") && $("ovBody").classList.remove("done", "fail");
  document.querySelector(".ov-body").classList.remove("done", "fail");
  $("ovMark").classList.remove("warn");
  $("ovMark").innerHTML = "&#x2B22;";
  $("ovHeading").textContent = opts.dryRun ? "SIMULATING" : "REMOVING";
  $("ovTarget").textContent = (app ? app.name : "target") + "  ·  " + targets.length + " traces queued";
  $("console").innerHTML = "";
  $("ovBytes").textContent = "0 B";
  $("ovCount").textContent = "0 / " + targets.length;
  $("ovFailed").textContent = "0";
  $("ovElapsed").textContent = "0.0s";
  $("ovPct").textContent = "0%";
  $("ovBar").style.width = "0%";
  $("ovClose").classList.add("hidden");
  $("ovExport").classList.add("hidden");

  overlay.startAt = Date.now();
  overlay.total = targets.length;
  overlay.done = 0;
  overlay.bytes = 0;
  overlay.failed = 0;

  logLine("work", "init", (opts.dryRun ? "dry run — " : "") + "engine armed: " + targets.length + " traces");
  if (opts.force) logLine("fail", "mode", "FORCED MODE - vendor uninstaller bypassed, locked files queued for reboot");
  logLine("work", "mode", opts.secureErase ? "secure overwrite enabled" : (opts.recycleBin ? "recycle bin mode" : "fast delete"));
  if (opts.killProcesses) logLine("work", "proc", "process watch active");
  if (opts.createRestorePoint) logLine("work", "safe", "creating a system restore checkpoint");
  startShredder();
  overlay.timer = setInterval(tickClock, 100);

  const unlistenFns = [];
  try {
    if (TAURI.event && TAURI.event.listen) {
      const off = await TAURI.event.listen("remove:progress", (ev) => onProgress(ev.payload));
      unlistenFns.push(off);
    }
  } catch (e) {
    console.warn("event listen failed", e);
  }

  let report = null;
  try {
    report = await invoke("run_removal", {
      id: removedId,
      options: opts,
      targets: targets,
    });
  } catch (e) {
    logLine("fail", "error", String(e));
  }

  unlistenFns.forEach((f) => { try { f(); } catch (_) {} });
  clearInterval(overlay.timer);
  stopShredder();
  finish(report, opts);
  state.lastReport = report;
  state.running = false;
  $("scanBtn").disabled = false;
  updateSelInfo();
  if (report && !opts.dryRun) {
    await verifyAfter(report, removedId);
  }
}

function onProgress(p) {
  if (!p) return;
  const cls = p.status === "ok" ? "ok" : (p.status === "failed" ? "fail" : (p.status === "blocked" ? "warn" : "work"));
  const tag = p.status === "ok" ? "done" : (p.status === "failed" ? "err" : (p.status === "blocked" ? "deny" : "···"));
  const short = String(p.path || "").split(INV).pop() || p.path;
  if (p.status !== "working") {
    logLine(cls, tag, p.label.toLowerCase() + " → " + short + (p.detail ? "  (" + p.detail + ")" : ""));
  }
  if (p.bytesDone > overlay.bytes) overlay.bytes = p.bytesDone;
  $("ovBytes").textContent = fmtBytes(overlay.bytes);
  if (p.status === "failed" || p.status === "blocked") overlay.failed++;
  if (p.status === "blocked") overlay.blocked = (overlay.blocked || 0) + 1;
  $("ovFailed").textContent = overlay.failed;
  if (p.index > 0) {
    overlay.done = Math.max(overlay.done, p.index);
    $("ovCount").textContent = overlay.done + " / " + overlay.total;
    const pct = Math.min(99, Math.round((overlay.done / Math.max(1, overlay.total)) * 100));
    $("ovPct").textContent = pct + "%";
    $("ovBar").style.width = pct + "%";
    if (overlay.shredder) {
      try {
        if (typeof overlay.shredder.setProgress === "function") overlay.shredder.setProgress(pct / 100);
        if (typeof overlay.shredder.setPass === "function") {
          overlay.shredder.setPass(p.status === "working" ? 1 : (p.status === "ok" ? 2 : 0));
        }
      } catch (_) {}
    }
    setShredLabel(p.status === "working" ? "OVERWRITING" : "ERASING");
  }
}

function logLine(cls, tag, msg) {
  const box = $("console");
  const ln = document.createElement("div");
  ln.className = "ln " + cls;
  ln.innerHTML =
    '<span class="t">' + stamp() + "</span>" +
    '<span class="tag">' + esc(tag) + "</span>" +
    '<span class="msg">' + esc(msg) + "</span>";
  box.appendChild(ln);
  while (box.children.length > 260) box.removeChild(box.firstChild);
  box.scrollTop = box.scrollHeight;
}

function tickClock() {
  const s = (Date.now() - overlay.startAt) / 1000;
  $("ovElapsed").textContent = s.toFixed(1) + "s";
}

function finish(report, opts) {
  const body = document.querySelector(".ov-body");
  $("ovPct").textContent = "100%";
  $("ovBar").style.width = "100%";
  $("ovElapsed").textContent = (((Date.now() - overlay.startAt) / 1000) || 0).toFixed(1) + "s";

  if (report) {
    overlay.bytes = report.bytesReclaimed || overlay.bytes;
    $("ovBytes").textContent = fmtBytes(overlay.bytes);
    const skipped = report.skipped || 0;
    const total = report.ok + report.failed + skipped;
    $("ovCount").textContent = (opts.dryRun ? skipped : report.ok) + " / " + total;
    $("ovFailed").textContent = report.failed;
    $("ovHeading").textContent = opts.dryRun
      ? "SIMULATION COMPLETE"
      : (report.failed > 0 ? "PARTIAL REMOVAL" : "REMOVAL COMPLETE");
    $("ovTarget").textContent =
      report.appName + "  ·  " + fmtBytes(report.bytesReclaimed) + " reclaimed  ·  " +
      (report.durationMs / 1000).toFixed(1) + "s";
    const blocked = report.blocked || 0;
    if (opts.dryRun) {
      logLine("ok", "sum", skipped + " traces would be removed, " + report.failed + " failed");
    } else {
      logLine("ok", "sum", report.ok + " traces removed, " + report.failed + " failed" +
        (skipped > 0 ? ", " + skipped + " skipped" : ""));
    }
    logLine("ok", "sum", "reclaimed " + fmtBytes(report.bytesReclaimed));
    if (report.rebootRequired) logLine("fail", "warn", "some files were locked - reboot to finish");
    if (report.queuedReboot > 0) logLine("warn", "queued", report.queuedReboot + " items queued for deletion at the next reboot");
    if (report.restorePoint) logLine("ok", "safe", "restore point created: " + report.restorePoint);
    if (report.stillInstalled) logLine("fail", "residue", "the program is still registered - see the verification banner");
    if (blocked > 0) {
      logLine("warn", "deny", blocked + " traces need administrator rights - relaunch elevated");
    } else if (report.failed > 0 && !report.elevated) {
      logLine("fail", "warn", "elevation required for the remaining traces");
    }
    body.classList.add(report.failed > 0 ? "fail" : "done");
    $("ovMark").classList.toggle("warn", report.failed > 0);
    $("ovMark").innerHTML = report.failed > 0 ? "&#x26A0;" : "&#x2713;";
  } else {
    body.classList.add("fail");
    $("ovHeading").textContent = "REMOVAL ABORTED";
  }
  $("ovClose").classList.remove("hidden");
  if (report) $("ovExport").classList.remove("hidden");
  setShredLabel("COMPLETE");
}

// ---------------------------------------------------------------- verification
async function verifyAfter(report, removedId) {
  const targetId = removedId || state.selectedId;
  if (targetId) {
    try {
      const v = await invoke("verify_app", { id: targetId });
      renderVerify(v, report);
    } catch (e) {
      console.error(e);
    }
  }
  // Force a live registry re-enumeration so an uninstalled program leaves the
  // sidebar immediately without needing a manual RESCAN click.
  await loadApps(true);
  await refreshSysInfo();
}

function renderVerify(v, report) {
  const box = $("verify");
  const residue = (v && v.residue) || [];
  const procs = (v && v.processes) || [];
  const clean = v && !v.keyPresent && !v.installDirPresent && residue.length === 0;
  box.className = "verify " + (clean ? "clean" : "dirty");
  box.classList.remove("hidden");
  if (clean) {
    box.innerHTML =
      '<div class="v-mark">&#x2713;</div><div>' +
      "<b>VERIFIED CLEAN</b>" +
      "registry key gone · install folder gone · 0 residue · the program is no longer installed" +
      "</div>";
    logLine("ok", "verify", "verified clean - nothing left on disk or in the registry");
    return;
  }
  const items = residue.map((r) => "<li>" + esc(r) + "</li>").join("");
  const procNote = procs.length
    ? "<li>" + procs.length + " process(es) still running: " + esc(procs.map((p) => p.name).join(", ")) + "</li>"
    : "";
  box.innerHTML =
    '<div class="v-mark">&#x26A0;</div><div>' +
    "<b>RESIDUE DETECTED</b>" +
    "some traces survived. " +
    (report && report.elevated ? "" : "Run Abu as administrator and remove again.") +
    "<ul>" + items + procNote + "</ul>" +
    "</div>";
  logLine("warn", "verify", residue.length + " item(s) still present - see the banner");
}

// ---------------------------------------------------------------- export
async function exportLog() {
  const lines = Array.prototype.map
    .call($("console").children, (el) => (el.textContent || "").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const head = [
    "Abu Uninstaller removal report",
    "program : " + (state.lastAppName || "unknown"),
    "date    : " + new Date().toISOString(),
    "host    : " + ($("sysHost").textContent || ""),
    "user    : " + ($("sysUser").textContent || ""),
    "elevated: " + ($("elevText").textContent || ""),
    "",
    "--- trace log ---",
  ].join("\n");
  try {
    const path = await invoke("export_report", {
      appName: state.lastAppName || "abu",
      text: head + "\n" + lines.join("\n") + "\n",
    });
    logLine("ok", "export", "log written to " + path);
  } catch (e) {
    logLine("fail", "export", String(e));
  }
}

async function exportAppsCsv() {
  try {
    const path = await invoke("export_apps_csv");
    showToast("Exported inventory CSV → " + path, "ok");
  } catch (e) {
    showToast("Export failed: " + String(e), "bad");
  }
}

// ---------------------------------------------------------------- forced uninstall
async function openForce() {
  if (state.running) return;
  if (!state.targets.length) await doScan();
  if (!state.targets.length) return;
  const app = state.apps.find((a) => a.id === state.selectedId);
  $("forceName").textContent = app ? app.name : "this program";
  if ($("optDry").checked) logLine("work", "mode", "forced uninstall with dry run stays a simulation");
  $("forceModal").classList.remove("hidden");
}
function closeForce() { $("forceModal").classList.add("hidden"); }

// ---------------------------------------------------------------- ghosts
async function openGhosts() {
  $("ghostModal").classList.remove("hidden");
  $("ghostList").innerHTML = '<div class="ghost-empty">inspecting the registry…</div>';
  $("ghostDeleteAll").classList.add("hidden");
  try {
    state.ghosts = await invoke("list_ghosts");
  } catch (e) {
    console.error(e);
    state.ghosts = [];
  }
  renderGhosts();
}

function renderGhosts() {
  const host = $("ghostList");
  const list = state.ghosts || [];
  $("ghostCount").textContent = list.length ? "(" + list.length + ")" : "";
  $("ghostDeleteAll").classList.toggle("hidden", list.length === 0);
  if (!list.length) {
    host.innerHTML = '<div class="ghost-empty">No ghost entries. Nothing to clean.</div>';
    return;
  }
  host.innerHTML = "";
  list.forEach((g) => {
    const row = document.createElement("div");
    row.className = "ghost-row";
    row.innerHTML =
      '<div class="gr-name">' + esc(g.name) + "</div>" +
      '<button class="ghost">DELETE KEY</button>' +
      '<div class="gr-reason">' + esc(g.reason) +
        (g.installLocation ? "  ·  " + esc(g.installLocation) : "") + "</div>" +
      '<div class="gr-key">' + esc(g.hive + "\\" + g.keyPath) + "  ·  " + esc(g.arch) + "</div>";
    const btn = row.querySelector("button");
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      btn.textContent = "…";
      try {
        const ok = await invoke("remove_ghost", { hive: g.hive, keyPath: g.keyPath, arch: g.arch });
        if (ok) {
          state.ghosts = state.ghosts.filter((x) => x.id !== g.id);
          renderGhosts();
          await loadApps(true);
        } else {
          btn.textContent = "DENIED";
          btn.classList.add("force");
        }
      } catch (e) {
        console.error(e);
        btn.textContent = "FAILED";
      }
    });
    host.appendChild(row);
  });
}

async function deleteAllGhosts() {
  const list = (state.ghosts || []).slice();
  if (!list.length) return;
  const btn = $("ghostDeleteAll");
  btn.disabled = true;
  btn.textContent = "CLEANING…";
  let removed = 0;
  for (const g of list) {
    try {
      const ok = await invoke("remove_ghost", { hive: g.hive, keyPath: g.keyPath, arch: g.arch });
      if (ok) {
        removed++;
        state.ghosts = state.ghosts.filter((x) => x.id !== g.id);
      }
    } catch (e) {
      console.error(e);
    }
  }
  btn.disabled = false;
  btn.textContent = "DELETE ALL";
  renderGhosts();
  if (removed > 0) {
    await loadApps(true);
    showToast("Removed " + removed + " ghost entr" + (removed === 1 ? "y" : "ies"), "ok");
  }
}

// ---------------------------------------------------------------- shred canvas
function startShredder() {
  const canvas = $("shredCanvas");
  if (!canvas) return;
  const fx = window.AbuFX;
  if (fx && fx.available && fx.shred && typeof fx.shred.start === "function") {
    try {
      const reducedMotion = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
      fx.shred.start(canvas, { reducedMotion });
      overlay.shredder = fx.shred;
      return;
    } catch (_) {}
  }
  overlay.shredder = null;
  if (!canvas.getContext) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  const W = canvas.clientWidth || 520;
  const H = 220;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.scale(dpr, dpr);

  const cols = 34;
  const rows = 14;
  const cw = W / cols;
  const ch = H / rows;
  let cells = [];
  let frame = 0;

  function reset() {
    cells = [];
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        cells.push({
          x, y,
          v: Math.random(),
          lit: Math.random() < 0.12 ? 1 : 0,
          speed: 0.004 + Math.random() * 0.02,
        });
      }
    }
  }
  reset();

  function draw() {
    frame++;
    ctx.fillStyle = "rgba(5,6,10,0.32)";
    ctx.fillRect(0, 0, W, H);
    for (const c of cells) {
      c.v += c.speed;
      if (c.v > 1) {
        c.v = 0;
        c.lit = Math.random() < 0.55 ? 1 : 0;
      }
      const px = c.x * cw;
      const py = c.y * ch;
      const intensity = c.lit ? Math.max(0, 1 - c.v) : c.v * 0.16;
      if (intensity <= 0.01) continue;
      const gch = Math.round(139 * intensity + 80 * intensity);
      const b = Math.round(250 * intensity);
      ctx.fillStyle = "rgba(" + Math.min(255, Math.round(167 * intensity)) + "," + Math.min(255, gch) + "," + Math.min(255, b) + "," + (0.10 + intensity * 0.85) + ")";
      ctx.fillRect(px + 1, py + 1, cw - 2, 2);
      if (c.lit && c.v < 0.5) {
        ctx.fillStyle = "rgba(167,139,250," + (0.5 - c.v) * 1.2 + ")";
        ctx.fillRect(px + 1, py + 1, cw - 2, ch - 2);
      }
    }
    const sy = (frame * 1.6) % H;
    const grad = ctx.createLinearGradient(0, sy - 26, 0, sy);
    grad.addColorStop(0, "rgba(34,211,238,0)");
    grad.addColorStop(1, "rgba(34,211,238,0.10)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, sy - 26, W, 26);
    ctx.fillStyle = "rgba(34,211,238,0.55)";
    ctx.fillRect(0, sy, W, 1);

    if (typeof requestAnimationFrame === "function") {
      overlay.raf = requestAnimationFrame(draw);
    }
  }
  draw();
}

function stopShredder() {
  if (overlay.shredder && typeof overlay.shredder.stop === "function") {
    try { overlay.shredder.stop(); } catch (_) {}
    overlay.shredder = null;
    return;
  }
  if (overlay.raf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(overlay.raf);
  overlay.raf = null;
  const canvas = $("shredCanvas");
  if (!canvas || !canvas.getContext) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = "rgba(5,6,10,0.9)";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

function setShredLabel(txt) {
  $("shredLabel").textContent = txt;
}

// ---------------------------------------------------------------- keyboard nav
function moveSelection(delta) {
  if (state.running || state.batchMode) return;
  const sorted = sortApps(state.filtered);
  if (!sorted.length) return;
  const idx = sorted.findIndex((a) => a.id === state.selectedId);
  const next = idx < 0 ? 0 : Math.max(0, Math.min(sorted.length - 1, idx + delta));
  selectApp(sorted[next].id);
  const row = document.querySelector('#appList .app-item[data-id="' + CSS.escape(sorted[next].id) + '"]');
  if (row && row.scrollIntoView) row.scrollIntoView({ block: "nearest" });
}

// ---------------------------------------------------------------- wiring
function wire() {
  $("search").addEventListener("input", applyFilter);
  document.addEventListener("keydown", (e) => {
    const appsVisible = !$("viewApps").classList.contains("hidden");
    const anyModal =
      !$("forceModal").classList.contains("hidden") ||
      !$("ghostModal").classList.contains("hidden") ||
      !$("overlay").classList.contains("hidden");

    if (e.key === "Escape") {
      if (!$("forceModal").classList.contains("hidden")) closeForce();
      else if (!$("ghostModal").classList.contains("hidden")) $("ghostModal").classList.add("hidden");
      else if (!$("overlay").classList.contains("hidden") && !state.running) closeOverlay();
      return;
    }

    if (!appsVisible || anyModal) return;

    if ((e.key === "/" || (e.ctrlKey && e.key.toLowerCase() === "f")) && document.activeElement !== $("search")) {
      e.preventDefault();
      $("search").focus();
      $("search").select();
    } else if (e.key === "F5") {
      e.preventDefault();
      if (!state.running) loadApps(true);
    } else if (e.key === "ArrowDown" && document.activeElement !== $("sortSel")) {
      e.preventDefault();
      moveSelection(1);
    } else if (e.key === "ArrowUp" && document.activeElement !== $("sortSel")) {
      e.preventDefault();
      moveSelection(-1);
    } else if (e.key === "Enter" && document.activeElement !== $("search") && state.selectedId && !state.scan) {
      doScan();
    }
  });

  $("refreshBtn").addEventListener("click", async () => {
    if (state.running) return;
    await loadApps(true);
    await refreshSysInfo();
    showToast("Rescanned " + state.apps.length + " installed programs", "ok");
  });
  $("scanBtn").addEventListener("click", doScan);
  $("removeBtn").addEventListener("click", () => doRemove(false));
  $("ovClose").addEventListener("click", closeOverlay);
  $("ovExport").addEventListener("click", exportLog);

  $("sortSel").addEventListener("change", () => {
    state.sort = $("sortSel").value;
    savePref("abu.sort", state.sort);
    renderApps();
  });

  $("appFilters").addEventListener("click", (ev) => {
    const pill = ev.target && ev.target.closest ? ev.target.closest(".pill") : null;
    if (!pill) return;
    state.scopeFilter = pill.dataset.filter || "all";
    $("appFilters").querySelectorAll(".pill").forEach((p) => p.classList.toggle("active", p === pill));
    applyFilter();
  });

  $("traceFilters").addEventListener("click", (ev) => {
    const pill = ev.target && ev.target.closest ? ev.target.closest(".pill") : null;
    if (!pill) return;
    state.traceFilter = pill.dataset.kind || "all";
    syncTraceFilterPills();
    renderTargets();
  });

  $("batchBtn").addEventListener("click", () => toggleBatchMode(false));
  $("batchClear").addEventListener("click", () => {
    state.batchIds.clear();
    syncBatchBar();
    renderApps();
  });
  $("batchRun").addEventListener("click", doBatchRemove);
  $("exportAppsBtn").addEventListener("click", exportAppsCsv);

  ["optUninstaller", "optKill", "optSecure", "optRegistry", "optRecycle", "optRestore"].forEach((id) => {
    const el = $(id);
    if (el) el.addEventListener("change", () => savePref("abu." + id, el.checked ? "1" : "0"));
  });

  $("forceBtn").addEventListener("click", openForce);
  $("forceCancel").addEventListener("click", closeForce);
  $("forceCancelX").addEventListener("click", closeForce);
  $("forceGo").addEventListener("click", () => {
    closeForce();
    $("optKill").checked = true;
    if (state.chosen.size > 0) doRemove(true);
  });

  $("ghostBtn").addEventListener("click", openGhosts);
  $("ghostClose").addEventListener("click", () => $("ghostModal").classList.add("hidden"));
  $("ghostCloseX").addEventListener("click", () => $("ghostModal").classList.add("hidden"));
  $("ghostDeleteAll").addEventListener("click", deleteAllGhosts);
  $("ghostShell").addEventListener("click", () => invoke("refresh_shell"));

  $("revealBtn").addEventListener("click", () => {
    const app = state.apps.find((a) => a.id === state.selectedId);
    if (app && app.installLocation) invoke("reveal_path", { path: app.installLocation });
  });

  $("regeditBtn").addEventListener("click", async () => {
    const app = state.apps.find((a) => a.id === state.selectedId);
    if (!app || !app.keyPath) return;
    try {
      await invoke("open_regedit", { hive: app.hive, keyPath: app.keyPath });
    } catch (e) {
      showToast("Could not open Regedit: " + String(e), "bad");
    }
  });

  $("selectAll").addEventListener("click", () => {
    if (state.running) return;
    visibleTargets().forEach((t) => state.chosen.add(t.id));
    renderTargets();
  });
  $("selectNone").addEventListener("click", () => {
    if (state.running) return;
    visibleTargets().forEach((t) => state.chosen.delete(t.id));
    renderTargets();
  });

  $("elevBadge").addEventListener("click", async () => {
    try { await invoke("elevate"); } catch (e) { console.error(e); }
  });

  $("wcMin").addEventListener("click", () => appWindow.minimize());
  $("wcMax").addEventListener("click", async () => {
    const max = await appWindow.isMaximized();
    if (max) appWindow.unmaximize(); else appWindow.maximize();
  });
  $("wcClose").addEventListener("click", () => appWindow.close());
}

async function closeOverlay() {
  if (state.running) return;
  $("overlay").classList.add("hidden");
  const rep = state.lastReport;
  const wasDryRun = state.lastDryRun || (rep && rep.dryRun);
  if (rep && !wasDryRun) {
    // Live re-enumeration guarantees the sidebar drops removed apps even if a
    // vendor uninstaller finished asynchronously while the summary was open.
    await loadApps(true);
    await refreshSysInfo();
    const stillPresent = state.selectedId && state.apps.some((a) => a.id === state.selectedId);
    if (!stillPresent) {
      clearSelection();
      showToast("Removed " + (rep.appName || "program") + " from installed list", "ok");
      return;
    }
    if (state.scan) await doScan();
  }
}

window.APP_UI = {
  state,
  boot,
  loadApps,
  applyFilter,
  selectApp,
  doScan,
  doRemove,
  doBatchRemove,
  closeOverlay,
  toggleBatchMode,
  toggleBatchItem,
  openGhosts,
  deleteAllGhosts,
};

window.addEventListener("DOMContentLoaded", () => {
  wire();
  boot();
});
