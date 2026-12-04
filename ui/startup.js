"use strict";
// Startup Manager tab: inspect, enable/disable (via Windows StartupApproved),
// open target folders, or remove Run-key and Startup-folder entries.
(function () {
  var TAURI = window.__TAURI__;
  var invoke = function (cmd, args) { return TAURI.core.invoke(cmd, args); };
  var $ = function (id) { return document.getElementById(id); };

  var st = {
    list: [],
    loaded: false,
    query: "",
    filter: "all",
    sort: "name",
    selectedId: null,
    busy: false,
    icons: {},
    iconRequested: {},
  };

  function mono(name) {
    var s = String(name || "").trim();
    for (var i = 0; i < s.length; i++) {
      if (/[A-Za-z0-9\u0E00-\u0E7F]/.test(s[i])) return s[i].toUpperCase();
    }
    return "▪";
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function current() {
    for (var i = 0; i < st.list.length; i++) {
      if (st.list[i].id === st.selectedId) return st.list[i];
    }
    return null;
  }

  function visible() {
    var q = st.query.trim().toLowerCase();
    var out = st.list.filter(function (e) {
      if (st.filter === "enabled" && !e.enabled) return false;
      if (st.filter === "disabled" && e.enabled) return false;
      if (st.filter === "user" && e.scope !== "user") return false;
      if (st.filter === "machine" && e.scope !== "machine") return false;
      if (st.filter === "missing" && e.exists) return false;
      if (!q) return true;
      return (e.name + " " + e.command + " " + e.location).toLowerCase().indexOf(q) >= 0;
    });
    out.sort(function (a, b) {
      if (st.sort === "status") {
        var d = (a.enabled ? 0 : 1) - (b.enabled ? 0 : 1);
        if (d) return d;
      } else if (st.sort === "scope") {
        var s = a.scope.localeCompare(b.scope);
        if (s) return s;
      }
      return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    });
    return out;
  }

  function rowHtml(e) {
    var sel = st.selectedId === e.id ? " sel" : "";
    var stateCls = e.enabled ? "running" : "stopped";
    var stateTxt = e.enabled ? "enabled" : "disabled";
    var missingBadge = !e.exists ? ' <span class="st-miss">MISSING</span>' : "";
    var scopeCls = e.scope === "machine" ? "auto" : "manual";
    var scopeTxt = e.scope === "machine" ? "MACHINE" : "USER";
    var kindSub = e.kind === "folder" ? "startup folder" : (e.hive + (e.arch ? " · " + e.arch : ""));
    var url = e.targetPath ? st.icons[e.targetPath] : null;
    var icoInner = (url && url.indexOf("data:image/") === 0)
      ? '<img src="' + url + '" alt="" draggable="false" />'
      : esc(mono(e.name));
    return '<div class="svc-row st-row' + sel + '" role="button" tabindex="0" data-id="' + esc(e.id) + '" title="' + esc(e.command) + '">' +
      '<span class="svc-state ' + stateCls + '"><i></i>' + stateTxt + "</span>" +
      '<span class="st-entry-wrap"><span class="row-ico" aria-hidden="true">' + icoInner + '</span><span class="st-entry-txt"><div class="svc-name">' + esc(e.name) + missingBadge + '</div><div class="svc-id">' + esc(kindSub) + "</div></span></span>" +
      '<span><span class="chip ' + scopeCls + '">' + scopeTxt + "</span></span>" +
      '<span class="svc-img" title="' + esc(e.command) + '">' + esc(e.command) + "</span>" +
      "</div>";
  }

  function queueIcons(entries) {
    var paths = [];
    for (var i = 0; i < entries.length; i++) {
      var p = entries[i].targetPath;
      if (p && entries[i].exists && !st.iconRequested[p]) {
        st.iconRequested[p] = true;
        paths.push(p);
      }
    }
    if (!paths.length) return;
    invoke("path_icons", { paths: paths }).then(function (map) {
      if (map && typeof map === "object" && !Array.isArray(map)) {
        Object.assign(st.icons, map);
        render();
      }
    }).catch(function () {});
  }

  function render() {
    var rows = visible();
    var html = rows.length
      ? rows.map(rowHtml).join("")
      : '<div class="targets-empty">no startup entries match this filter</div>';
    $("startupRows").innerHTML = html;
    queueIcons(rows);

    var enabled = st.list.filter(function (e) { return e.enabled; }).length;
    var disabled = st.list.length - enabled;
    var missing = st.list.filter(function (e) { return !e.exists; }).length;
    $("startupStats").textContent = rows.length + " of " + st.list.length + " entries";
    $("stTotal").textContent = String(st.list.length);
    $("stEnabled").textContent = String(enabled);
    $("stDisabled").textContent = String(disabled);
    $("stMissing").textContent = String(missing);
    $("startupTabCount").textContent = st.list.length ? String(st.list.length) : "0";
    syncActions();
  }

  function syncActions() {
    var e = current();
    var on = !!e && !st.busy;
    $("stReveal").disabled = !on || !(e && e.targetPath);
    $("stEnable").disabled = !on || (e && e.enabled);
    $("stDisable").disabled = !on || (e && !e.enabled);
    $("stDelete").disabled = !on;
    if (!e) {
      $("startupSel").textContent = "no startup entry selected";
      return;
    }
    $("startupSel").textContent = e.name + " · " + (e.enabled ? "enabled" : "disabled") + " · " + e.location;
  }

  function select(id) {
    st.selectedId = id;
    document.querySelectorAll("#startupRows .svc-row").forEach(function (r) {
      r.classList.toggle("sel", r.dataset.id === id);
    });
    syncActions();
  }

  function note(text, kind) {
    var el = $("startupNote");
    el.textContent = text;
    el.className = "svc-note" + (kind ? " " + kind : "");
  }

  function loadStartup() {
    return invoke("list_startup").then(function (list) {
      st.list = Array.isArray(list) ? list : [];
      st.loaded = true;
      if (st.selectedId && !current()) st.selectedId = null;
      render();
      return st.list;
    }).catch(function (e) {
      st.list = [];
      st.selectedId = null;
      render();
      $("startupRows").innerHTML = '<div class="targets-empty">could not read startup entries: ' + esc(e) + "</div>";
    });
  }

  function toggleCurrent(enable) {
    var e = current();
    if (!e || st.busy) return;
    st.busy = true;
    syncActions();
    invoke("toggle_startup", {
      kind: e.kind,
      scope: e.scope,
      arch: e.arch || "",
      name: e.name,
      enabled: !!enable,
    }).then(function () {
      note((enable ? "Enabled " : "Disabled ") + e.name + " via Windows StartupApproved.", "ok");
      return loadStartup();
    }).catch(function (err) {
      note("Failed to update " + e.name + ": " + String(err), "bad");
    }).finally(function () {
      st.busy = false;
      syncActions();
    });
  }

  function openDeleteModal() {
    var e = current();
    if (!e || st.busy) return;
    $("stDelName").textContent = e.name;
    $("stDelLoc").textContent = e.location;
    $("startupDelModal").classList.remove("hidden");
  }

  function closeDeleteModal() {
    $("startupDelModal").classList.add("hidden");
  }

  function confirmDelete() {
    var e = current();
    closeDeleteModal();
    if (!e || st.busy) return;
    st.busy = true;
    syncActions();
    invoke("remove_startup", {
      kind: e.kind,
      hive: e.hive || "",
      keyPath: e.keyPath || "",
      arch: e.arch || "",
      name: e.name,
    }).then(function () {
      st.selectedId = null;
      note("Removed startup entry: " + e.name, "ok");
      return loadStartup();
    }).catch(function (err) {
      note("Could not delete " + e.name + ": " + String(err), "bad");
    }).finally(function () {
      st.busy = false;
      syncActions();
    });
  }

  function wire() {
    $("startupSearch").addEventListener("input", function () {
      st.query = $("startupSearch").value;
      render();
    });
    $("startupSort").addEventListener("change", function () {
      st.sort = $("startupSort").value;
      render();
    });
    $("startupRefresh").addEventListener("click", loadStartup);
    $("startupReload").addEventListener("click", loadStartup);

    $("startupFilters").addEventListener("click", function (ev) {
      var btn = ev.target.closest(".pill");
      if (!btn) return;
      st.filter = btn.dataset.filter || "all";
      $("startupFilters").querySelectorAll(".pill").forEach(function (p) {
        p.classList.toggle("active", p === btn);
      });
      render();
    });

    $("startupRows").addEventListener("click", function (ev) {
      var row = ev.target.closest(".svc-row");
      if (row && row.dataset.id) select(row.dataset.id);
    });

    $("stReveal").addEventListener("click", function () {
      var e = current();
      if (e && e.targetPath) invoke("reveal_path", { path: e.targetPath });
    });
    $("stEnable").addEventListener("click", function () { toggleCurrent(true); });
    $("stDisable").addEventListener("click", function () { toggleCurrent(false); });
    $("stDelete").addEventListener("click", openDeleteModal);
    $("stDelCancel").addEventListener("click", closeDeleteModal);
    $("stDelCancelX").addEventListener("click", closeDeleteModal);
    $("stDelGo").addEventListener("click", confirmDelete);

    document.addEventListener("keydown", function (e) {
      var active = !$("viewStartup").classList.contains("hidden");
      if (!active) return;
      if (e.key === "/" && document.activeElement !== $("startupSearch")) {
        e.preventDefault();
        $("startupSearch").focus();
        $("startupSearch").select();
      } else if (e.key === "Escape" && !$("startupDelModal").classList.contains("hidden")) {
        closeDeleteModal();
      }
    });

    document.addEventListener("abu:tab", function (ev) {
      if (ev.detail === "startup") loadStartup();
    });
  }

  window.STARTUP_UI = { state: st, loadStartup: loadStartup, render: render };

  window.addEventListener("DOMContentLoaded", function () {
    wire();
    // Preload startup count badge gently after boot.
    loadStartup();
  });
})();
