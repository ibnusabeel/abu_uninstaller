"use strict";
// Extended Utility Suite controller:
//   1. SERVICE PRESETS  (managed by services.js — untouched)
//   2. DEBLOAT & TWEAKS (35 live-inspected reversible Windows optimizations)
//   3. DEEP CLEANER     (12 temp / shader / browser / WU / Recycle Bin targets)
//   4. BLOATWARE APPS   (UWP / Store bloatware remover with safety guards)
//   5. RAM & BOOST      (Live RAM meter + working-set trim, CompactOS, WinSxS, DNS, Explorer)
(function () {
  var TAURI = window.__TAURI__;
  var invoke = function (cmd, args) { return TAURI.core.invoke(cmd, args); };
  var $ = function (id) { return document.getElementById(id); };

  var st = {
    mode: "presets",
    elevated: false,
    busy: false,
    // tweaks
    tweaks: [],
    tweakCat: "all",
    tweakQuery: "",
    tweakDry: false,
    // cleaner
    cleanTargets: [],
    cleanChecked: {},
    cleanDry: false,
    cleanFreedTotal: 0,
    // bloat
    appx: [],
    appxLoaded: false,
    appxFilter: "bloat",
    appxQuery: "",
    appxChecked: {},
    appxDry: false,
    // boost
    mem: null,
    compactOs: null,
    memTimer: null,
  };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function fmt(n) { return (Number(n) || 0).toLocaleString("en-US"); }

  function fmtBytes(n) {
    var v = Number(n) || 0;
    var units = ["B", "KB", "MB", "GB", "TB"];
    var idx = 0;
    while (v >= 1024 && idx < units.length - 1) { v /= 1024; idx++; }
    return idx === 0 ? v + " B" : v.toFixed(v >= 100 ? 0 : v >= 10 ? 1 : 2) + " " + units[idx];
  }

  function now() { return new Date().toLocaleTimeString("en-GB", { hour12: false }); }

  function appendLog(boxId, text, cls) {
    var box = $(boxId);
    if (!box) return;
    var line = document.createElement("div");
    if (cls) line.className = cls;
    line.textContent = text;
    box.appendChild(line);
    while (box.childNodes.length > 220) box.removeChild(box.firstChild);
    box.scrollTop = box.scrollHeight;
  }

  // ---------------------------------------------------------------- mode nav

  var MODE_PANES = {
    presets: { rail: "utilRailPresets", stage: "utilPanePresets" },
    tweaks:  { rail: "utilRailTweaks",  stage: "utilPaneTweaks" },
    cleaner: { rail: "utilRailCleaner", stage: "utilPaneCleaner" },
    bloat:   { rail: "utilRailBloat",   stage: "utilPaneBloat" },
    boost:   { rail: "utilRailBoost",   stage: "utilPaneBoost" },
  };

  function showMode(mode) {
    if (!MODE_PANES[mode]) mode = "presets";
    st.mode = mode;
    document.querySelectorAll("#utilNav .util-nav-btn").forEach(function (b) {
      b.classList.toggle("active", b.dataset.umode === mode);
    });
    Object.keys(MODE_PANES).forEach(function (k) {
      var on = k === mode;
      var r = $(MODE_PANES[k].rail);
      var s = $(MODE_PANES[k].stage);
      if (r) r.classList.toggle("hidden", !on);
      if (s) s.classList.toggle("hidden", !on);
    });
    if (mode === "tweaks" && !st.tweaks.length) loadTweaks();
    if (mode === "cleaner" && !st.cleanTargets.length) scanCleaner();
    if (mode === "bloat" && !st.appxLoaded) loadAppx();
    if (mode === "boost") {
      refreshMemory();
      if (!st.compactOs) loadCompactOs();
    }
  }

  // --------------------------------------------------------- 2. DEBLOAT & TWEAKS

  function visibleTweaks() {
    var q = st.tweakQuery.trim().toLowerCase();
    return st.tweaks.filter(function (t) {
      if (st.tweakCat !== "all" && t.category !== st.tweakCat) return false;
      if (!q) return true;
      return (t.id + " " + t.title + " " + t.desc + " " + t.category).toLowerCase().indexOf(q) >= 0;
    });
  }

  function renderTweaks() {
    var rows = visibleTweaks();
    var appliedCount = st.tweaks.filter(function (t) { return t.applied; }).length;
    var lowRiskUnapplied = st.tweaks.filter(function (t) { return !t.applied && t.risk === "low"; }).length;

    if ($("navBadgeTweaks")) $("navBadgeTweaks").textContent = st.tweaks.length ? appliedCount + "/" + st.tweaks.length : "—";
    if ($("twStatApplied")) $("twStatApplied").textContent = fmt(appliedCount) + " / " + fmt(st.tweaks.length);
    if ($("twStatAvailable")) $("twStatAvailable").textContent = fmt(st.tweaks.length - appliedCount);
    if ($("twStatSafe")) $("twStatSafe").textContent = fmt(lowRiskUnapplied);
    if ($("twStatShowing")) $("twStatShowing").textContent = fmt(rows.length);

    if (!rows.length) {
      $("tweakRows").innerHTML = '<div class="targets-empty">no tweaks match this filter</div>';
      return;
    }

    $("tweakRows").innerHTML = rows.map(function (t) {
      var btn = t.applied
        ? '<button class="tw-btn revert" data-tw-act="revert" data-tw-id="' + esc(t.id) + '">REVERT</button>'
        : '<button class="tw-btn apply" data-tw-act="apply" data-tw-id="' + esc(t.id) + '">APPLY</button>';
      var imp = t.impact === "high"
        ? '<span class="chip impact-high">HIGH IMPACT</span>'
        : (t.impact === "medium" ? '<span class="chip impact-medium">MED IMPACT</span>' : "");
      var adm = t.needsAdmin ? '<span class="chip admin-tag">ADMIN</span>' : "";
      return '<div class="tw-row' + (t.applied ? " applied" : "") + '">' +
        '<span class="tw-badge' + (t.applied ? " on" : "") + '">' + (t.applied ? "APPLIED" : "DEFAULT") + "</span>" +
        '<div class="tw-main">' +
          '<div class="tw-head">' +
            '<span class="tw-title">' + esc(t.title) + "</span>" +
            '<span class="chip">' + esc(t.category.toUpperCase()) + "</span>" +
            imp +
            '<span class="risk ' + esc(t.risk) + '">' + esc(t.risk) + "</span>" +
            adm +
          "</div>" +
          '<div class="tw-desc">' + esc(t.desc) + "</div>" +
          '<div class="tw-cur">state: ' + esc(t.current) + "</div>" +
        "</div>" +
        '<div class="tw-actions">' + btn + "</div>" +
      "</div>";
    }).join("");
  }

  function loadTweaks() {
    if ($("tweakStatus")) $("tweakStatus").textContent = "inspecting Windows registry & power settings…";
    return invoke("list_tweaks").then(function (list) {
      if (!Array.isArray(list)) throw new Error("invalid tweaks response");
      st.tweaks = list;
      renderTweaks();
      $("tweakStatus").textContent = "loaded " + list.length + " tweaks · live state detected";
      return list;
    }).catch(function (e) {
      $("tweakStatus").textContent = "failed to load tweaks: " + String(e);
      $("tweakRows").innerHTML = '<div class="targets-empty">' + esc(e) + "</div>";
    });
  }

  function runSingleTweak(id, revert) {
    if (st.busy) return Promise.resolve();
    st.busy = true;
    var act = revert ? "revert" : "apply";
    $("tweakStatus").textContent = (st.tweakDry ? "dry run " : "") + act + ": " + id + "…";
    return invoke("apply_tweak", { id: id, revert: !!revert, dryRun: !!st.tweakDry }).then(function (r) {
      appendLog("tweakConsole", (r.ok ? (st.tweakDry ? "  plan " : "  ok   ") : "  fail ") + r.id + " (" + r.action + ") · " + r.message, r.ok ? "ok" : "bad");
      $("tweakStatus").textContent = r.id + ": " + r.message;
      return loadTweaks();
    }).catch(function (e) {
      appendLog("tweakConsole", "! " + id + ": " + String(e), "bad");
      $("tweakStatus").textContent = "error: " + String(e);
    }).then(function () {
      st.busy = false;
    });
  }

  function runTweakBundle(kind) {
    if (st.busy || !st.tweaks.length) return Promise.resolve();
    var ids = [];
    var label = "";
    if (kind === "safe") {
      label = "SAFE LITE PROFILE";
      ids = st.tweaks.filter(function (t) { return !t.applied && t.risk === "low"; }).map(function (t) { return t.id; });
    } else if (kind === "max") {
      label = "MAX LITE PROFILE";
      ids = st.tweaks.filter(function (t) { return !t.applied && t.id !== "disable_mem_compression"; }).map(function (t) { return t.id; });
    } else if (kind === "gaming") {
      label = "GAMING & LATENCY BUNDLE";
      var gids = ["disable_game_dvr", "game_mode_on", "hags_on", "priority_separation", "disable_power_throttling", "ultimate_power_plan", "network_throttling_off", "disable_bg_apps", "disable_widgets", "disable_telemetry_tasks", "disable_edge_bg", "disable_chrome_bg"];
      ids = st.tweaks.filter(function (t) { return !t.applied && gids.indexOf(t.id) >= 0; }).map(function (t) { return t.id; });
    } else if (kind === "privacy") {
      label = "ZERO-TELEMETRY PRIVACY BUNDLE";
      ids = st.tweaks.filter(function (t) { return !t.applied && (t.category === "privacy" || t.category === "tasks" || t.id === "disable_widgets" || t.id === "disable_copilot"); }).map(function (t) { return t.id; });
    }
    if (!ids.length) {
      $("tweakStatus").textContent = label + ": all tweaks in this bundle are already applied";
      appendLog("tweakConsole", "= " + label + " — nothing new to apply", "dim");
      return Promise.resolve();
    }
    st.busy = true;
    $("tweakStatus").textContent = (st.tweakDry ? "dry run: " : "applying ") + label + " (" + ids.length + " tweaks)…";
    appendLog("tweakConsole", "> " + (st.tweakDry ? "dry run " : "apply ") + label + " · " + ids.length + " tweaks · " + now(), "dim");

    return invoke("apply_tweak_batch", { ids: ids, revert: false, dryRun: !!st.tweakDry }).then(function (results) {
      var ok = 0;
      (results || []).forEach(function (r) {
        if (r.ok) ok++;
        appendLog("tweakConsole", (r.ok ? (st.tweakDry ? "  plan " : "  ok   ") : "  fail ") + r.id + " · " + r.message, r.ok ? "ok" : "bad");
      });
      var summary = ok + " of " + ids.length + (st.tweakDry ? " planned (dry run)" : " applied");
      appendLog("tweakConsole", "< " + label + ": " + summary + " · " + now(), ok === ids.length ? "ok" : "bad");
      $("tweakStatus").textContent = label + ": " + summary;
      return loadTweaks();
    }).catch(function (e) {
      appendLog("tweakConsole", "! batch failed: " + String(e), "bad");
      $("tweakStatus").textContent = "batch failed: " + String(e);
    }).then(function () {
      st.busy = false;
    });
  }

  // ----------------------------------------------------------- 3. DEEP CLEANER

  function renderCleaner() {
    var totalBytes = 0, totalFiles = 0, selBytes = 0, selCount = 0;
    st.cleanTargets.forEach(function (t) {
      totalBytes += t.bytes || 0;
      totalFiles += t.files || 0;
      if (st.cleanChecked[t.id]) {
        selBytes += t.bytes || 0;
        selCount++;
      }
    });

    if ($("navBadgeCleaner")) $("navBadgeCleaner").textContent = st.cleanTargets.length ? fmtBytes(totalBytes) : "—";
    if ($("clStatTotal")) $("clStatTotal").textContent = fmtBytes(totalBytes);
    if ($("clStatSelected")) $("clStatSelected").textContent = fmtBytes(selBytes) + " (" + selCount + ")";
    if ($("clStatFiles")) $("clStatFiles").textContent = fmt(totalFiles);
    if ($("clStatFreed")) $("clStatFreed").textContent = fmtBytes(st.cleanFreedTotal);
    if ($("cleanRunBtn")) $("cleanRunBtn").disabled = st.busy || selCount === 0;

    if (!st.cleanTargets.length) {
      $("cleanRows").innerHTML = '<div class="targets-empty">click RESCAN JUNK to analyze temp folders, shader caches and Windows Update leftovers</div>';
      return;
    }

    $("cleanRows").innerHTML = st.cleanTargets.map(function (t) {
      var chk = st.cleanChecked[t.id] ? " checked" : "";
      var adm = t.needsAdmin ? '<span class="chip admin-tag">ADMIN</span>' : "";
      var tip = (t.paths || []).join("\n");
      return '<label class="cl-row" title="' + esc(tip) + '">' +
        '<input type="checkbox" data-cl-id="' + esc(t.id) + '"' + chk + " />" +
        '<div class="tw-main">' +
          '<div class="tw-head"><span class="tw-title">' + esc(t.title) + '</span><span class="chip">' + esc(t.category.toUpperCase()) + "</span>" + adm + "</div>" +
          '<div class="tw-desc">' + esc(t.desc) + "</div>" +
        "</div>" +
        '<span class="cl-files">' + fmt(t.files) + " files</span>" +
        '<span class="cl-bytes' + (t.bytes ? "" : " zero") + '">' + fmtBytes(t.bytes) + "</span>" +
      "</label>";
    }).join("");
  }

  function scanCleaner() {
    if (st.busy) return Promise.resolve();
    st.busy = true;
    $("cleanStatus").textContent = "scanning temp, shader, browser & Windows Update caches…";
    if ($("cleanScanBtn")) $("cleanScanBtn").disabled = true;
    return invoke("scan_cleaner").then(function (list) {
      if (!Array.isArray(list)) throw new Error("invalid cleaner scan");
      st.cleanTargets = list;
      if (!Object.keys(st.cleanChecked).length) {
        list.forEach(function (t) { st.cleanChecked[t.id] = !!t.defaultChecked; });
      }
      renderCleaner();
      var total = list.reduce(function (a, b) { return a + (b.bytes || 0); }, 0);
      $("cleanStatus").textContent = "scan complete · " + fmtBytes(total) + " reclaimable across " + list.length + " locations";
      return list;
    }).catch(function (e) {
      $("cleanStatus").textContent = "scan failed: " + String(e);
    }).then(function () {
      st.busy = false;
      if ($("cleanScanBtn")) $("cleanScanBtn").disabled = false;
      renderCleaner();
    });
  }

  function runCleaner() {
    if (st.busy) return Promise.resolve();
    var ids = st.cleanTargets.filter(function (t) { return st.cleanChecked[t.id]; }).map(function (t) { return t.id; });
    if (!ids.length) return Promise.resolve();
    st.busy = true;
    renderCleaner();
    $("cleanStatus").textContent = (st.cleanDry ? "dry run: " : "cleaning ") + ids.length + " target(s)…";
    appendLog("cleanConsole", "> " + (st.cleanDry ? "dry run " : "clean ") + ids.length + " target(s) · " + now(), "dim");

    return invoke("run_cleaner", { ids: ids, dryRun: !!st.cleanDry }).then(function (rep) {
      (rep.items || []).forEach(function (r) {
        appendLog("cleanConsole", (r.ok ? (rep.dryRun ? "  plan " : "  ok   ") : "  fail ") + r.title + " · " + fmtBytes(r.bytesFreed) + " · " + r.message, r.ok ? "ok" : "bad");
      });
      if (!rep.dryRun) st.cleanFreedTotal += rep.totalBytesFreed || 0;
      var msg = (rep.dryRun ? "would free " : "freed ") + fmtBytes(rep.totalBytesFreed) + " (" + fmt(rep.totalFilesRemoved) + " files, " + fmt(rep.totalSkipped) + " skipped · " + rep.durationMs + " ms)";
      appendLog("cleanConsole", "< " + msg, "ok");
      $("cleanStatus").textContent = msg;
      st.busy = false;
      return rep.dryRun ? null : scanCleaner();
    }).catch(function (e) {
      appendLog("cleanConsole", "! clean error: " + String(e), "bad");
      $("cleanStatus").textContent = "clean failed: " + String(e);
      st.busy = false;
      renderCleaner();
    });
  }

  // ----------------------------------------------------------- 4. BLOATWARE APPS

  function visibleAppx() {
    var q = st.appxQuery.trim().toLowerCase();
    return st.appx.filter(function (p) {
      if (st.appxFilter === "bloat" && !p.bloat) return false;
      if (st.appxFilter === "ms" && !p.microsoft) return false;
      if (st.appxFilter === "third" && p.microsoft) return false;
      if (!q) return true;
      return (p.label + " " + p.name + " " + p.desc).toLowerCase().indexOf(q) >= 0;
    });
  }

  function renderAppx() {
    var rows = visibleAppx();
    var bloatCount = st.appx.filter(function (p) { return p.bloat; }).length;
    var selCount = Object.keys(st.appxChecked).filter(function (k) { return st.appxChecked[k]; }).length;

    if ($("navBadgeBloat")) $("navBadgeBloat").textContent = st.appxLoaded ? String(bloatCount) : "—";
    if ($("blStatTotal")) $("blStatTotal").textContent = fmt(st.appx.length);
    if ($("blStatBloat")) $("blStatBloat").textContent = fmt(bloatCount);
    if ($("blStatSel")) $("blStatSel").textContent = fmt(selCount);
    if ($("bloatRemoveBtn")) $("bloatRemoveBtn").disabled = st.busy || selCount === 0;

    if (!st.appxLoaded) {
      $("bloatRows").innerHTML = '<div class="targets-empty">scanning Microsoft Store / UWP packages…</div>';
      return;
    }
    if (!rows.length) {
      $("bloatRows").innerHTML = '<div class="targets-empty">no packages match this filter</div>';
      return;
    }

    $("bloatRows").innerHTML = rows.map(function (p) {
      var chk = st.appxChecked[p.fullName] ? " checked" : "";
      var tag = p.bloat
        ? '<span class="chip bloat-tag">BLOAT</span>'
        : '<span class="chip">APP</span>';
      return '<label class="bl-row" title="' + esc(p.fullName) + '">' +
        '<input type="checkbox" data-bl-full="' + esc(p.fullName) + '"' + chk + " />" +
        tag +
        '<div class="tw-main">' +
          '<div class="tw-head"><span class="tw-title">' + esc(p.label) + '</span><span class="svc-id">' + esc(p.name) + "</span></div>" +
          '<div class="tw-desc">' + esc(p.desc) + "</div>" +
        "</div>" +
        '<span class="bl-ver">' + esc(p.version) + "</span>" +
      "</label>";
    }).join("");
  }

  function loadAppx() {
    if (st.busy) return Promise.resolve();
    st.busy = true;
    $("bloatStatus").textContent = "querying installed UWP / Store packages…";
    return invoke("list_appx").then(function (list) {
      if (!Array.isArray(list)) throw new Error("invalid appx response");
      st.appx = list;
      st.appxLoaded = true;
      st.appxChecked = {};
      renderAppx();
      var bloat = list.filter(function (p) { return p.bloat; }).length;
      $("bloatStatus").textContent = list.length + " removable packages found (" + bloat + " known bloatware) · core Store/Shell protected";
      return list;
    }).catch(function (e) {
      st.appxLoaded = true;
      st.appx = [];
      renderAppx();
      $("bloatStatus").textContent = "failed to query UWP apps: " + String(e);
    }).then(function () {
      st.busy = false;
      renderAppx();
    });
  }

  function removeSelectedAppx() {
    if (st.busy) return Promise.resolve();
    var pkgs = st.appx
      .filter(function (p) { return st.appxChecked[p.fullName]; })
      .map(function (p) { return { name: p.name, fullName: p.fullName }; });
    if (!pkgs.length) return Promise.resolve();
    var deprov = !!($("bloatDeprov") && $("bloatDeprov").checked);
    st.busy = true;
    renderAppx();
    $("bloatStatus").textContent = (st.appxDry ? "dry run: " : "removing ") + pkgs.length + " UWP package(s)…";
    appendLog("bloatConsole", "> " + (st.appxDry ? "dry run " : "remove ") + pkgs.length + " package(s)" + (deprov ? " + deprovision" : "") + " · " + now(), "dim");

    return invoke("remove_appx", { packages: pkgs, deprovision: deprov, dryRun: !!st.appxDry }).then(function (results) {
      var ok = 0;
      (results || []).forEach(function (r) {
        if (r.ok) ok++;
        appendLog("bloatConsole", (r.ok ? (st.appxDry ? "  plan " : "  ok   ") : "  fail ") + r.name + " · " + r.message, r.ok ? "ok" : "bad");
      });
      var msg = ok + " of " + pkgs.length + (st.appxDry ? " planned (dry run)" : " removed");
      appendLog("bloatConsole", "< " + msg + " · " + now(), ok === pkgs.length ? "ok" : "bad");
      $("bloatStatus").textContent = msg;
      st.busy = false;
      return st.appxDry ? renderAppx() : loadAppx();
    }).catch(function (e) {
      appendLog("bloatConsole", "! remove failed: " + String(e), "bad");
      $("bloatStatus").textContent = "remove failed: " + String(e);
      st.busy = false;
      renderAppx();
    });
  }

  // ----------------------------------------------------------- 5. RAM & BOOST

  function renderMemory() {
    var m = st.mem;
    if (!m) return;
    if ($("navBadgeBoost")) $("navBadgeBoost").textContent = m.loadPct + "%";
    if ($("ramBig")) $("ramBig").textContent = fmtBytes(m.usedBytes) + " / " + fmtBytes(m.totalBytes) + " (" + m.loadPct + "%)";
    if ($("ramAvail")) $("ramAvail").textContent = fmtBytes(m.availBytes);
    if ($("ramLoad")) $("ramLoad").textContent = m.loadPct + "%";
    if ($("ramPage")) $("ramPage").textContent = fmtBytes(m.pageAvailBytes) + " free / " + fmtBytes(m.pageTotalBytes);
    if ($("ramRailUsed")) $("ramRailUsed").textContent = fmtBytes(m.usedBytes);
    if ($("ramRailFree")) $("ramRailFree").textContent = fmtBytes(m.availBytes);
    if ($("ramRailLoad")) $("ramRailLoad").textContent = m.loadPct + "%";
    var fill = $("ramBarFill");
    if (fill) {
      fill.style.width = Math.min(100, Math.max(0, m.loadPct)) + "%";
      fill.classList.toggle("high", m.loadPct >= 80);
    }
  }

  function refreshMemory() {
    return invoke("memory_status").then(function (m) {
      st.mem = m;
      renderMemory();
      return m;
    }).catch(function () {});
  }

  function loadCompactOs() {
    return invoke("compact_os_status").then(function (info) {
      st.compactOs = info;
      if ($("compactOsBadge")) {
        $("compactOsBadge").textContent = info.enabled ? "COMPACT ON" : "STANDARD";
        $("compactOsBadge").className = "chip " + (info.enabled ? "auto" : "manual");
      }
      if ($("compactOsDesc")) $("compactOsDesc").textContent = info.statusText || "Windows built-in OS binary compression (saves 1.5–3 GB on C:\\Windows).";
      return info;
    }).catch(function () {});
  }

  function doTrimRam() {
    if (st.busy) return Promise.resolve();
    st.busy = true;
    if ($("trimRamBtn")) $("trimRamBtn").disabled = true;
    $("boostStatus").textContent = "trimming process working sets…";
    appendLog("boostConsole", "> trim RAM working sets · " + now(), "dim");
    return invoke("trim_ram").then(function (rep) {
      st.mem = rep.after;
      renderMemory();
      var msg = "freed " + fmtBytes(rep.freedBytes) + " · trimmed " + rep.trimmedProcesses + " processes (" + rep.before.loadPct + "% -> " + rep.after.loadPct + "%)";
      appendLog("boostConsole", "  ok   " + msg, "ok");
      $("boostStatus").textContent = msg;
    }).catch(function (e) {
      appendLog("boostConsole", "! trim RAM failed: " + String(e), "bad");
      $("boostStatus").textContent = "RAM trim failed: " + String(e);
    }).then(function () {
      st.busy = false;
      if ($("trimRamBtn")) $("trimRamBtn").disabled = false;
    });
  }

  function doQuickAction(id, label) {
    if (st.busy) return Promise.resolve();
    st.busy = true;
    $("boostStatus").textContent = "running: " + label + "…";
    appendLog("boostConsole", "> " + label + " · " + now(), "dim");
    return invoke("run_quick_action", { id: id }).then(function (r) {
      appendLog("boostConsole", (r.ok ? "  ok   " : "  fail ") + r.message, r.ok ? "ok" : "bad");
      if (r.detail) {
        r.detail.split(/\r?\n/).slice(0, 6).forEach(function (ln) {
          if (ln.trim()) appendLog("boostConsole", "       " + ln.trim(), "dim");
        });
      }
      $("boostStatus").textContent = r.message;
      if (id === "compact_os_on" || id === "compact_os_off") return loadCompactOs();
    }).catch(function (e) {
      appendLog("boostConsole", "! " + label + ": " + String(e), "bad");
      $("boostStatus").textContent = label + " failed: " + String(e);
    }).then(function () {
      st.busy = false;
      refreshMemory();
    });
  }

  // ------------------------------------------------------------------ wiring

  function wire() {
    document.querySelectorAll("#utilNav .util-nav-btn").forEach(function (btn) {
      btn.addEventListener("click", function () { showMode(btn.dataset.umode); });
    });

    document.addEventListener("abu:tab", function (e) {
      if (e.detail === "utility") {
        refreshMemory();
        if (st.mode === "tweaks" && !st.tweaks.length) loadTweaks();
        if (st.mode === "cleaner" && !st.cleanTargets.length) scanCleaner();
        if (st.mode === "bloat" && !st.appxLoaded) loadAppx();
        if (st.mode === "boost" && !st.compactOs) loadCompactOs();
      }
    });

    // Tweaks wiring
    if ($("tweakSearch")) $("tweakSearch").addEventListener("input", function () { st.tweakQuery = $("tweakSearch").value; renderTweaks(); });
    document.querySelectorAll("#tweakCats .pill").forEach(function (p) {
      p.addEventListener("click", function () {
        st.tweakCat = p.dataset.cat;
        document.querySelectorAll("#tweakCats .pill").forEach(function (x) { x.classList.toggle("active", x === p); });
        renderTweaks();
      });
    });
    if ($("tweakRows")) {
      $("tweakRows").addEventListener("click", function (e) {
        var b = e.target.closest ? e.target.closest("[data-tw-act]") : null;
        if (b) runSingleTweak(b.dataset.twId || b.getAttribute("data-tw-id"), (b.dataset.twAct || b.getAttribute("data-tw-act")) === "revert");
      });
    }
    if ($("tweakDryBtn")) {
      $("tweakDryBtn").addEventListener("click", function () {
        st.tweakDry = !st.tweakDry;
        $("tweakDryBtn").textContent = "DRY RUN: " + (st.tweakDry ? "ON" : "OFF");
        $("tweakDryBtn").classList.toggle("on", st.tweakDry);
      });
    }
    if ($("tweakRefreshBtn")) $("tweakRefreshBtn").addEventListener("click", loadTweaks);
    if ($("bundleSafeBtn")) $("bundleSafeBtn").addEventListener("click", function () { runTweakBundle("safe"); });
    if ($("bundleMaxBtn")) $("bundleMaxBtn").addEventListener("click", function () { runTweakBundle("max"); });
    if ($("bundleGamingBtn")) $("bundleGamingBtn").addEventListener("click", function () { runTweakBundle("gaming"); });
    if ($("bundlePrivacyBtn")) $("bundlePrivacyBtn").addEventListener("click", function () { runTweakBundle("privacy"); });
    if ($("tweakApplySafeTop")) $("tweakApplySafeTop").addEventListener("click", function () { runTweakBundle("safe"); });
    if ($("tweakApplyMaxTop")) $("tweakApplyMaxTop").addEventListener("click", function () { runTweakBundle("max"); });

    // Cleaner wiring
    if ($("cleanRows")) {
      $("cleanRows").addEventListener("change", function (e) {
        var id = e.target && (e.target.dataset ? e.target.dataset.clId : e.target.getAttribute("data-cl-id"));
        if (id) { st.cleanChecked[id] = !!e.target.checked; renderCleaner(); }
      });
    }
    if ($("cleanScanBtn")) $("cleanScanBtn").addEventListener("click", scanCleaner);
    if ($("cleanRunBtn")) $("cleanRunBtn").addEventListener("click", runCleaner);
    if ($("cleanDryBtn")) {
      $("cleanDryBtn").addEventListener("click", function () {
        st.cleanDry = !st.cleanDry;
        $("cleanDryBtn").textContent = "DRY RUN: " + (st.cleanDry ? "ON" : "OFF");
        $("cleanDryBtn").classList.toggle("on", st.cleanDry);
      });
    }
    if ($("cleanSelSafe")) $("cleanSelSafe").addEventListener("click", function () { st.cleanTargets.forEach(function (t) { st.cleanChecked[t.id] = !!t.defaultChecked; }); renderCleaner(); });
    if ($("cleanSelAll")) $("cleanSelAll").addEventListener("click", function () { st.cleanTargets.forEach(function (t) { st.cleanChecked[t.id] = true; }); renderCleaner(); });
    if ($("cleanSelNone")) $("cleanSelNone").addEventListener("click", function () { st.cleanTargets.forEach(function (t) { st.cleanChecked[t.id] = false; }); renderCleaner(); });

    // Bloatware wiring
    if ($("bloatSearch")) $("bloatSearch").addEventListener("input", function () { st.appxQuery = $("bloatSearch").value; renderAppx(); });
    document.querySelectorAll("#bloatFilters .pill").forEach(function (p) {
      p.addEventListener("click", function () {
        st.appxFilter = p.dataset.bfilter;
        document.querySelectorAll("#bloatFilters .pill").forEach(function (x) { x.classList.toggle("active", x === p); });
        renderAppx();
      });
    });
    if ($("bloatRows")) {
      $("bloatRows").addEventListener("change", function (e) {
        var full = e.target && (e.target.dataset ? e.target.dataset.blFull : e.target.getAttribute("data-bl-full"));
        if (full) { st.appxChecked[full] = !!e.target.checked; renderAppx(); }
      });
    }
    if ($("bloatScanBtn")) $("bloatScanBtn").addEventListener("click", loadAppx);
    if ($("bloatSelBloat")) $("bloatSelBloat").addEventListener("click", function () { st.appx.forEach(function (p) { st.appxChecked[p.fullName] = !!p.bloat; }); renderAppx(); });
    if ($("bloatSelNone")) $("bloatSelNone").addEventListener("click", function () { st.appxChecked = {}; renderAppx(); });
    if ($("bloatRemoveBtn")) $("bloatRemoveBtn").addEventListener("click", removeSelectedAppx);
    if ($("bloatDryBtn")) {
      $("bloatDryBtn").addEventListener("click", function () {
        st.appxDry = !st.appxDry;
        $("bloatDryBtn").textContent = "DRY RUN: " + (st.appxDry ? "ON" : "OFF");
        $("bloatDryBtn").classList.toggle("on", st.appxDry);
      });
    }

    // RAM & Boost wiring
    if ($("trimRamBtn")) $("trimRamBtn").addEventListener("click", doTrimRam);
    if ($("boostRefreshBtn")) $("boostRefreshBtn").addEventListener("click", function () { refreshMemory(); loadCompactOs(); });
    if ($("boostCompactOn")) $("boostCompactOn").addEventListener("click", function () { doQuickAction("compact_os_on", "Enable CompactOS"); });
    if ($("boostCompactOff")) $("boostCompactOff").addEventListener("click", function () { doQuickAction("compact_os_off", "Disable CompactOS"); });
    if ($("boostWinSxs")) $("boostWinSxs").addEventListener("click", function () { doQuickAction("winsxs_cleanup", "WinSxS Component Cleanup"); });
    if ($("boostFlushDns")) $("boostFlushDns").addEventListener("click", function () { doQuickAction("flush_dns", "Flush DNS Cache"); });
    if ($("boostResetNet")) $("boostResetNet").addEventListener("click", function () { doQuickAction("reset_network", "Reset Network Stack"); });
    if ($("boostExplorer")) $("boostExplorer").addEventListener("click", function () { doQuickAction("restart_explorer", "Restart Windows Explorer"); });
    if ($("boostRestorePoint")) $("boostRestorePoint").addEventListener("click", function () { doQuickAction("restore_point", "Create System Restore Point"); });
  }

  window.addEventListener("DOMContentLoaded", function () {
    if (!document.getElementById("viewUtility")) return;
    wire();
    invoke("sys_info").then(function (info) { st.elevated = !!(info && info.elevated); }).catch(function () {});
    refreshMemory();
    st.memTimer = setInterval(function () {
      var view = $("viewUtility");
      if (view && !view.classList.contains("hidden") && st.mode === "boost") refreshMemory();
    }, 3000);
  });

  window.UTIL_SUITE = {
    state: st,
    showMode: showMode,
    loadTweaks: loadTweaks,
    runSingleTweak: runSingleTweak,
    runTweakBundle: runTweakBundle,
    scanCleaner: scanCleaner,
    runCleaner: runCleaner,
    loadAppx: loadAppx,
    removeSelectedAppx: removeSelectedAppx,
    refreshMemory: refreshMemory,
    doTrimRam: doTrimRam,
    doQuickAction: doQuickAction,
  };
})();
