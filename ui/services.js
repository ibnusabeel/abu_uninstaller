"use strict";
// Services tab (browse / start / stop / re-arm any service) and the Utility tab
// (curated presets: update, defender, telemetry, speed, xbox, remote, ghost prep,
// service startup presets). Every change goes through sc.exe on the Rust side.
(function () {
  var TAURI = window.__TAURI__;
  var invoke = function (cmd, args) { return TAURI.core.invoke(cmd, args); };
  var $ = function (id) { return document.getElementById(id); };

  // Stopping or disabling any of these takes the session down with it.
  var CRITICAL = ["rpcss", "dcomlaunch", "winmgmt", "eventlog", "gpsvc", "plugplay", "power", "profsvc",
    "schedule", "usermanager", "samss", "lsm", "winlogon", "brokerinfrastructure", "cryptsvc",
    "trustedinstaller", "securityhealthservice", "coremessagingregisternotification", "wudfsvc"];

  var START_LABEL = { auto: "AUTO", delayed: "DELAYED", manual: "MANUAL", disabled: "DISABLED", boot: "BOOT", system: "SYSTEM", unknown: "UNKNOWN" };
  var ACTION_LABEL = { disable: "DISABLE", disabled: "DISABLE", manual: "MANUAL", auto: "AUTO", delayed: "DELAYED" };
  var STATUS_ORDER = { running: 0, start_pending: 1, stop_pending: 2, paused: 3, stopped: 4, unknown: 5 };
  var START_ORDER = { auto: 0, delayed: 1, manual: 2, boot: 3, system: 4, disabled: 5, unknown: 6 };

  var st = {
    list: [],
    listLoaded: false,
    query: "",
    sort: "name",
    filter: "all",
    selected: null,
    busy: false,
    presets: [],
    presetId: null,
    dry: false,
    elevated: false,
    changes: 0,
    lastRun: null,
  };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fmt(n) { return (Number(n) || 0).toLocaleString("en-US"); }
  function now() { return new Date().toLocaleTimeString("en-GB", { hour12: false }); }

  // ------------------------------------------------------------- services

  function visible() {
    var q = st.query.trim().toLowerCase();
    var out = st.list.filter(function (s) {
      if (st.filter === "running" && s.status !== "running") return false;
      if (st.filter === "stopped" && s.status !== "stopped") return false;
      if (st.filter === "disabled" && s.start !== "disabled") return false;
      if (st.filter === "auto" && s.start !== "auto" && s.start !== "delayed") return false;
      if (!q) return true;
      return (s.name + " " + s.display + " " + s.image).toLowerCase().indexOf(q) >= 0;
    });
    out.sort(function (a, b) {
      if (st.sort === "state") {
        var d = (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9);
        if (d) return d;
      } else if (st.sort === "startup") {
        var e = (START_ORDER[a.start] ?? 9) - (START_ORDER[b.start] ?? 9);
        if (e) return e;
      }
      return a.display.toLowerCase() < b.display.toLowerCase() ? -1 : 1;
    });
    return out;
  }

  function rowHtml(s) {
    var sel = st.selected === s.name ? " sel" : "";
    var status = String(s.status || "unknown").replace(/-/g, "_");
    return '<div class="svc-row' + sel + '" role="button" tabindex="0" data-name="' + esc(s.name) + '" title="' + esc(s.desc || s.display) + '">' +
      '<span class="svc-state ' + esc(status) + '"><i></i>' + esc(status.replace(/_/g, " ")) + "</span>" +
      '<span><div class="svc-name">' + esc(s.display) + '</div><div class="svc-id">' + esc(s.name) + "</div></span>" +
      '<span><span class="chip ' + esc(s.start) + '">' + esc(START_LABEL[s.start] || s.start) + "</span></span>" +
      '<span class="svc-img" title="' + esc(s.image) + '">' + esc(s.image) + "</span>" +
      "</div>";
  }

  function render() {
    var rows = visible();
    var cap = rows.slice(0, 600);
    var html = cap.map(rowHtml).join("");
    if (!cap.length) html = '<div class="targets-empty">no service matches this filter</div>';
    else if (rows.length > cap.length) html += '<div class="targets-empty">+' + fmt(rows.length - cap.length) + " more — narrow the filter</div>";
    $("svcRows").innerHTML = html;

    var running = st.list.filter(function (s) { return s.status === "running"; }).length;
    var disabled = st.list.filter(function (s) { return s.start === "disabled"; }).length;
    $("svcStats").textContent = fmt(rows.length) + " of " + fmt(st.list.length) + " services";
    $("svcTotal").textContent = fmt(st.list.length);
    $("svcRunning").textContent = fmt(running);
    $("svcDisabled").textContent = fmt(disabled);
    $("svcTabCount").textContent = st.list.length ? fmt(st.list.length) : "—";
    syncActions();
  }

  function current() {
    for (var i = 0; i < st.list.length; i++) if (st.list[i].name === st.selected) return st.list[i];
    return null;
  }

  function syncActions() {
    var s = current();
    var on = !!s;
    ["svcStart", "svcStop", "svcRestart", "svcAuto", "svcManual", "svcDisable"].forEach(function (id) {
      $(id).disabled = !on || st.busy;
    });
    if (!s) {
      $("svcSel").textContent = "no service selected";
      return;
    }
    $("svcSel").textContent = s.name + " · " + (s.status || "unknown") + " · " + (START_LABEL[s.start] || s.start);
  }

  function select(name) {
    st.selected = name;
    document.querySelectorAll("#svcRows .svc-row").forEach(function (r) {
      r.classList.toggle("sel", r.dataset.name === name);
    });
    syncActions();
  }

  function note(text, kind) {
    var el = $("svcNote");
    el.textContent = text;
    el.className = "svc-note" + (kind ? " " + kind : "");
  }

  function loadServices() {
    return invoke("list_services").then(function (list) {
      if (!Array.isArray(list)) throw new Error("invalid service list");
      st.list = list;
      st.listLoaded = true;
      render();
      if (st.presetId) renderPreset();
      return st.list;
    }).catch(function (e) {
      st.listLoaded = false;
      st.list = [];
      st.selected = null;
      render();
      if (st.presetId) renderPreset();
      $("svcRows").innerHTML = '<div class="targets-empty">could not read the service table: ' + esc(e) + "</div>";
    });
  }

  function guarded(name, action) {
    var low = String(name).toLowerCase();
    if (CRITICAL.indexOf(low) >= 0 && (action === "stop" || action === "disable" || action === "disabled" || action === "manual" || action === "restart")) {
      note(low + " is required for Windows to run — " + action + " refused", "bad");
      return true;
    }
    return false;
  }

  function act(action) {
    var s = current();
    if (!s || st.busy) return;
    if (guarded(s.name, action)) return;
    if (action === "disabled") {
      askConfirm({
        title: "DISABLE SERVICE",
        html: "Attempt to set <b>" + esc(s.display) + "</b> (" + esc(s.name) + ") startup type to <b>disabled</b>.<br />" +
          "— this does not stop a service that is already running<br />" +
          "— dependent programs may stop working; record the current settings first",
        note: "Startup type changes need administrator rights.",
        go: "DISABLE",
        run: function () { return doAction(s.name, "disabled"); },
      });
      return;
    }
    doAction(s.name, action);
  }

  function doAction(name, action) {
    st.busy = true;
    syncActions();
    note("applying " + action + " to " + name + " …");
    return invoke("set_service", { name: name, action: action }).then(function (msg) {
      note(name + ": " + msg, "ok");
      return loadServices();
    }).catch(function (e) {
      note(name + ": " + String(e), "bad");
    }).then(function () {
      st.busy = false;
      syncActions();
    });
  }

  // -------------------------------------------------------------- utility

  function presetById(id) {
    for (var i = 0; i < st.presets.length; i++) if (st.presets[i].id === id) return st.presets[i];
    return null;
  }

  function svcState(name) {
    var low = String(name).toLowerCase();
    for (var i = 0; i < st.list.length; i++) if (st.list[i].name.toLowerCase() === low) return st.list[i];
    return null;
  }

  function renderPresetList() {
    var html = st.presets.map(function (p) {
      var active = p.id === st.presetId ? " active" : "";
      return '<div class="util-item' + active + '" role="button" tabindex="0" data-id="' + esc(p.id) + '">' +
        '<span class="ui-title">' + esc(p.title) + "</span>" +
        '<span class="risk ' + esc(p.risk) + '">' + esc(p.risk) + "</span>" +
        '<span class="ui-sub">' + esc(p.blurb) + "</span>" +
        "</div>";
    }).join("");
    $("utilList").innerHTML = html || '<div class="targets-empty">no presets</div>';
    $("utilCount").textContent = String(st.presets.length);
  }

  function renderPreset() {
    var p = presetById(st.presetId);
    if (!p) return;
    $("utilTitle").textContent = p.title;
    $("utilBlurb").textContent = p.blurb;
    $("utilMeta").innerHTML =
      '<span class="risk ' + esc(p.risk) + '">' + esc(p.risk) + " RISK</span>" +
      '<span class="chip">' + p.items.length + " SERVICES</span>" +
      '<span class="chip">' + (st.dry ? "DRY RUN" : "LIVE") + "</span>";
    var noteEl = $("utilNote");
    noteEl.textContent = p.note;
    noteEl.className = "util-note" + (p.risk === "high" ? " high" : "");

    $("utilItems").innerHTML = p.items.map(function (i) {
      var live = svcState(i.name);
      var state = live ? (live.status + " · " + (START_LABEL[live.start] || live.start)) : (st.listLoaded ? "not in service list" : "state unavailable");
      return '<div class="util-item-row">' +
        '<span class="un" title="' + esc(i.name) + '">' + esc(i.name) + "</span>" +
        '<span class="ul">' + esc(i.why) + "</span>" +
        '<span class="uc"><span class="chip act">' + esc(ACTION_LABEL[i.action] || i.action) + "</span></span>" +
        '<span class="uc"><span class="svc-state ' + (live ? esc(live.status) : "unknown") + '"><i></i>' + esc(state) + "</span></span>" +
        "</div>";
    }).join("");
  }

  function selectPreset(id) {
    st.presetId = id;
    document.querySelectorAll("#utilList .util-item").forEach(function (row) {
      row.classList.toggle("active", row.dataset.id === id);
    });
    renderPreset();
  }

  function log(text, cls) {
    var box = $("utilConsole");
    var line = document.createElement("div");
    if (cls) line.className = cls;
    line.textContent = text;
    box.appendChild(line);
    while (box.childNodes.length > 220) box.removeChild(box.firstChild);
    box.scrollTop = box.scrollHeight;
  }

  function runPreset(id, dry) {
    var p = presetById(id);
    if (!p || st.busy) return Promise.resolve();
    st.busy = true;
    st.changes = 0;
    syncActions();
    $("utilStatus").textContent = (dry ? "dry run: " : "applying: ") + p.title.toLowerCase();
    $("utilApply").disabled = true;
    $("utilDry").disabled = true;
    log("> " + (dry ? "dry run " : "apply ") + p.id + " · " + p.items.length + " services · " + now(), "dim");
    if (dry) log("Preview only: service existence and permissions are not checked.", "dim");

    // The returned list is authoritative; events may be missed or duplicated.
    return invoke("apply_service_preset", { id: id, dryRun: !!dry }).then(function (results) {
      if (!Array.isArray(results)) throw new Error("invalid preset response");
      var remaining = p.items.map(function (i) { return i.name.toLowerCase(); });
      var ok = 0, invalid = false;
      results.forEach(function (r) {
        if (!r || typeof r.name !== "string" || typeof r.ok !== "boolean") { invalid = true; return; }
        var index = remaining.indexOf(r.name.toLowerCase());
        if (index < 0) { invalid = true; return; }
        remaining.splice(index, 1);
        log((r.ok ? (dry ? "  plan " : "  ok   ") : "  fail ") + r.name + " — " + r.action + " · " + r.message, r.ok ? "ok" : "bad");
        if (r.ok) ok++;
      });
      if (!dry) st.changes = ok;
      var complete = !invalid && remaining.length === 0;
      var summary = ok + " of " + p.items.length + (dry ? " planned (preview only)" : " reported successful");
      if (!complete) summary += " — incomplete or invalid results";
      log("< " + summary + " · " + now(), complete && ok === p.items.length ? "ok" : "bad");
      $("utilStatus").textContent = summary;
      st.lastRun = now();
      $("utilLast").textContent = st.lastRun;
      if (!dry) return loadServices();
    }).catch(function (e) {
      log("! " + String(e), "bad");
      $("utilStatus").textContent = "request failed: " + String(e) + (dry ? "" : " — changes may be partial; refresh and check");
      if (!dry) return loadServices();
    }).then(function () {
      st.busy = false;
      $("utilApply").disabled = false;
      $("utilDry").disabled = false;
      syncActions();
    });
  }

  // One confirm dialog for both tabs.
  var pending = null;
  function askConfirm(o) {
    pending = o.run;
    $("utilModalTitle").textContent = o.title;
    $("utilWarn").innerHTML = o.html;
    $("utilModalNote").textContent = o.note || "";
    $("utilGo").textContent = o.go || "APPLY";
    $("utilModal").classList.remove("hidden");
  }
  function closeConfirm() {
    pending = null;
    $("utilModal").classList.add("hidden");
  }

  function applySelected() {
    var p = presetById(st.presetId);
    if (!p || st.busy) return;
    if (st.dry) { runPreset(p.id, true); return; }
    if (!st.elevated) {
      $("utilAdmin").classList.remove("hidden");
      $("utilStatus").textContent = "not elevated — Windows will refuse these changes";
      return;
    }
    var html = p.items.map(function (i) {
      return "— <b>" + esc(i.name) + "</b> (" + esc(i.label) + ") &rarr; " + esc(ACTION_LABEL[i.action] || i.action).toLowerCase();
    }).join("<br />");
    askConfirm({
      title: "APPLY " + p.title,
      html: html,
      note: p.note + " Previous settings are not saved; record them before applying. Disabling startup does not stop a running service. Changes may fail.",
      go: "APPLY " + p.items.length,
      run: function () { return runPreset(p.id, false); },
    });
  }

  // ---------------------------------------------------------------- wiring

  function setElevation(elevated) {
    st.elevated = !!elevated;
    $("svcRights").textContent = elevated ? "ADMIN" : "USER";
    $("utilRights").textContent = elevated ? "ADMIN" : "USER";
    $("utilAdmin").classList.toggle("hidden", !!elevated);
  }

  function wire() {
    document.addEventListener("abu:tab", function (e) {
      if (e.detail === "services" && !st.list.length) loadServices();
      if (e.detail === "utility") {
        if (!st.presets.length) loadPresets();
        else if (!st.list.length) loadServices();
      }
    });

    document.addEventListener("keydown", function (e) {
      if ($("viewServices").classList.contains("hidden")) return;
      if (e.key === "/" && document.activeElement !== $("svcSearch")) {
        e.preventDefault();
        e.stopPropagation();
        $("svcSearch").focus();
        $("svcSearch").select();
      }
    }, true);

    $("svcSearch").addEventListener("input", function () { st.query = $("svcSearch").value; render(); });
    $("svcSort").addEventListener("change", function () { st.sort = $("svcSort").value; render(); });
    $("svcRefresh").addEventListener("click", function () { loadServices(); });
    $("svcReload").addEventListener("click", function () { loadServices(); });
    $("svcToUtility").addEventListener("click", function () { if (window.AbuTabs) window.AbuTabs.show("utility"); });

    function selectServiceRow(e) {
      var row = e.target.closest ? e.target.closest(".svc-row") : null;
      if (row && row.dataset.name) select(row.dataset.name);
    }
    $("svcRows").addEventListener("click", selectServiceRow);
    $("svcRows").addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectServiceRow(e); }
    });

    document.querySelectorAll("#svcFilters .pill").forEach(function (b) {
      b.addEventListener("click", function () {
        st.filter = b.dataset.filter;
        document.querySelectorAll("#svcFilters .pill").forEach(function (x) { x.classList.toggle("active", x === b); });
        render();
      });
    });

    $("svcStart").addEventListener("click", function () { act("start"); });
    $("svcStop").addEventListener("click", function () { act("stop"); });
    $("svcRestart").addEventListener("click", function () { act("restart"); });
    $("svcAuto").addEventListener("click", function () { act("auto"); });
    $("svcManual").addEventListener("click", function () { act("manual"); });
    $("svcDisable").addEventListener("click", function () { act("disabled"); });

    function selectPresetRow(e) {
      var item = e.target.closest ? e.target.closest(".util-item") : null;
      if (item && item.dataset.id) selectPreset(item.dataset.id);
    }
    $("utilList").addEventListener("click", selectPresetRow);
    $("utilList").addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectPresetRow(e); }
    });
    $("utilApply").addEventListener("click", applySelected);
    $("utilDry").addEventListener("click", function () {
      st.dry = !st.dry;
      $("utilDry").textContent = "DRY RUN: " + (st.dry ? "ON" : "OFF");
      $("utilDry").classList.toggle("on", st.dry);
      $("utilMode").textContent = st.dry ? "dry run" : "apply";
      if (st.presetId) renderPreset();
    });
    $("utilElevate").addEventListener("click", function () {
      invoke("elevate").then(function (ok) { if (!ok) $("utilStatus").textContent = "elevation was refused"; }).catch(function (e) { $("utilStatus").textContent = "elevation failed: " + String(e); });
    });

    $("utilCancel").addEventListener("click", closeConfirm);
    $("utilCancelX").addEventListener("click", closeConfirm);
    $("utilGo").addEventListener("click", function () {
      var run = pending;
      closeConfirm();
      if (run) run();
    });
  }

  function loadPresets() {
    return invoke("service_presets").then(function (list) {
      if (!Array.isArray(list)) throw new Error("invalid preset list");
      st.presets = list.map(function (p) {
        if (p.id === "defender") return Object.assign({}, p, { note: "Windows may block changes to protected security services even with administrator rights. Disabling protection increases security risk; review individual results." });
        return p;
      });
      renderPresetList();
      if (st.presets.length) selectPreset(st.presets[0].id);
    }).catch(function (e) {
      $("utilList").innerHTML = '<div class="targets-empty">' + esc(e) + "</div>";
    });
  }

  window.addEventListener("DOMContentLoaded", function () {
    if (!document.getElementById("viewServices")) return;
    wire();
    invoke("sys_info").then(function (info) { setElevation(info && info.elevated); }).catch(function () {});
    loadServices();
    loadPresets();
  });

  // Exposed for the headless harness.
  window.SVC_UI = {
    state: st,
    render: render,
    renderPreset: renderPreset,
    selectPreset: selectPreset,
    select: select,
    visible: visible,
    loadServices: loadServices,
    loadPresets: loadPresets,
    setElevation: setElevation,
  };
})();
