"use strict";
// Process Manager tab: live snapshot, CPU deltas, kill / kill-tree / freeze,
// and reveal-in-explorer. Kept in its own file so the uninstall view owns
// nothing but uninstalling.
(function () {
  const TAURI = window.__TAURI__;
  const invoke = (cmd, args) => TAURI.core.invoke(cmd, args);
  const $ = (id) => document.getElementById(id);
  const INV = String.fromCharCode(92);

  const st = {
    list: [],
    prev: new Map(),
    lastAt: null,
    cpu: new Map(),
    query: "",
    sort: "mem",
    filter: "all",
    selected: null,
    auto: true,
    timer: null,
    busy: false,
    frozen: new Set(),
    pending: null,
  };
  const procIcons = new Map();
  const procIconRequested = new Set();

  function procMono(name) {
    const s = String(name || "").trim();
    for (let i = 0; i < s.length; i++) {
      if (/[A-Za-z0-9\u0E00-\u0E7F]/.test(s[i])) return s[i].toUpperCase();
    }
    return "▪";
  }

  function queueProcIcons(rows) {
    const paths = [];
    for (let i = 0; i < rows.length; i++) {
      const p = rows[i].path;
      if (p && !procIconRequested.has(p)) {
        procIconRequested.add(p);
        paths.push(p);
      }
    }
    if (!paths.length) return;
    const CHUNK = 40;
    (async () => {
      for (let i = 0; i < paths.length; i += CHUNK) {
        try {
          const map = await invoke("path_icons", { paths: paths.slice(i, i + CHUNK) });
          if (map && typeof map === "object" && !Array.isArray(map)) {
            let added = false;
            for (const k of Object.keys(map)) {
              procIcons.set(k, map[k]);
              added = true;
            }
            if (added) render();
          }
        } catch (_) {}
      }
    })();
  }

  function fmtBytes(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + " B";
    const u = ["KB", "MB", "GB", "TB"];
    let i = -1;
    do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
    return (n >= 100 ? n.toFixed(0) : n.toFixed(n >= 10 ? 1 : 2)) + " " + u[i];
  }
  function fmtNum(n) { return (Number(n) || 0).toLocaleString("en-US"); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  function tabOf(name) {
    return document.querySelector('#tabs .tab[data-tab="' + name + '"]');
  }

  // Tab visibility belongs to the shared router; this module only reacts.
  function switchTab(name) {
    if (window.AbuTabs) return window.AbuTabs.show(name);
    const isApps = name === "apps";
    $("viewApps").classList.toggle("hidden", !isApps);
    $("viewProcs").classList.toggle("hidden", isApps);
  }

  function startAuto() {
    if (st.timer) return;
    st.timer = setInterval(() => { if (st.auto && !st.busy) loadProcs(); }, 2500);
  }
  function stopAuto() {
    if (st.timer) clearInterval(st.timer);
    st.timer = null;
  }

  function cpuFor(p) {
    return st.cpu.has(p.pid) ? st.cpu.get(p.pid) : null;
  }

  async function loadProcs() {
    if (st.busy) return;
    st.busy = true;
    try {
      const rows = await invoke("list_processes");
      const now = performance.now();
      const dt = st.lastAt == null ? 0 : now - st.lastAt;
      const cpu = new Map();
      if (dt >= 40) {
        for (const p of rows) {
          const before = st.prev.get(p.pid);
          if (before && p.createdAtTicks != null && p.createdAtTicks === before.createdAtTicks &&
              Number.isFinite(p.cpuMs) && Number.isFinite(before.cpuMs) && p.cpuMs >= before.cpuMs) {
            // 100% means one fully occupied logical core.
            cpu.set(p.pid, (p.cpuMs - before.cpuMs) / dt * 100);
          }
        }
      }
      st.cpu = cpu;
      if (st.lastAt == null || dt >= 40) {
        st.prev = new Map(rows.map((p) => [p.pid, p]));
        st.lastAt = now;
      }
      st.list = rows;
      if (st.selected != null && !st.list.some((p) => p.pid === st.selected)) st.selected = null;
      render();
    } catch (e) {
      $("procRows").innerHTML = '<div class="targets-empty">process table unavailable: ' + esc(e) + "</div>";
    }
    st.busy = false;
    if (st.pendingRefresh) { st.pendingRefresh = false; setTimeout(loadProcs, 450); }
  }

  function matches(p) {
    const q = st.query.trim().toLowerCase();
    if (q) {
      const hit = (p.name || "").toLowerCase().includes(q) ||
        (p.path || "").toLowerCase().includes(q) ||
        String(p.pid) === q ||
        String(p.ppid) === q;
      if (!hit) return false;
    }
    if (st.filter === "frozen") return st.frozen.has(p.pid);
    if (st.filter === "system") {
      return p.critical || /windows[\\/](system32|syswow64|winsxs)/i.test(p.path || "");
    }
    if (st.filter === "apps") {
      if (p.critical) return false;
      return !/^c:[\\/](windows|programdata)[\\/]?/i.test(p.path || "");
    }
    return true;
  }

  function sorted(list) {
    const copy = list.slice();
    const by = st.sort;
    copy.sort((a, b) => {
      if (by === "cpu") return (cpuFor(b) ?? -1) - (cpuFor(a) ?? -1);
      if (by === "name") return String(a.name).toLowerCase().localeCompare(String(b.name).toLowerCase());
      if (by === "pid") return a.pid - b.pid;
      return (b.memBytes || 0) - (a.memBytes || 0);
    });
    return copy;
  }

  function render() {
    const body = $("procRows");
    const rows = sorted(st.list.filter(matches));
    let mem = 0;
    let cpu = 0;
    st.list.forEach((p) => {
      mem += p.memBytes || 0;
      cpu += cpuFor(p) ?? 0;
    });
    $("procStats").textContent = fmtNum(rows.length) + " / " + fmtNum(st.list.length) + " processes";
    $("pfCount").textContent = fmtNum(st.list.length);
    $("pfMem").textContent = fmtBytes(mem);
    $("pfCpu").textContent = st.cpu.size ? (cpu / 100).toFixed(1) + " cores" : "—";
    $("procCount").textContent = fmtNum(st.list.length);
    $("pfAuto").textContent = st.auto ? "2.5 s" : "paused";

    if (!rows.length) {
      body.innerHTML = '<div class="targets-empty">no process matches this filter.</div>';
      updateBar();
      return;
    }
    const LIMIT = 400;
    const shown = rows.slice(0, LIMIT);
    const frag = document.createDocumentFragment();
    shown.forEach((p) => {
      const cpuPct = cpuFor(p);
      const row = document.createElement("div");
      row.className = "pt-row proc" + (p.pid === st.selected ? " sel" : "") + (st.frozen.has(p.pid) ? " frozen" : "");
      row.dataset.pid = p.pid;
      const badge = p.critical ? '<em class="pbadge crit">critical</em>'
        : (st.frozen.has(p.pid) ? '<em class="pbadge ice">frozen</em>'
        : (p.selfHost ? '<em class="pbadge self">this app</em>' : ""));
      const pct = cpuPct == null ? null : Math.round(cpuPct);
      const iconUrl = p.path ? procIcons.get(p.path) : null;
      const icoHtml = (iconUrl && iconUrl.startsWith("data:image/"))
        ? '<img src="' + iconUrl + '" alt="" draggable="false" />'
        : esc(procMono(p.name));
      row.innerHTML =
        '<span class="ppid">' + p.pid + "</span>" +
        '<span class="pname"><span class="row-ico" aria-hidden="true">' + icoHtml + '</span><b>' + esc(p.name) + "</b>" + badge + "</span>" +
        '<span class="pcpu">' +
          '<i style="width:' + (pct == null ? 0 : Math.min(100, pct)) + '%"></i>' +
          "<em>" + (pct == null ? "—" : pct + "%") + "</em>" +
        "</span>" +
        '<span class="pmem">' + fmtBytes(p.memBytes) + "</span>" +
        '<span class="pthr">' + fmtNum(p.threads) + "</span>" +
        '<span class="ppath" title="' + esc(p.path || "(path hidden)") + '">' + esc(p.path || "—") + "</span>" +
        '<span class="pacts">' +
          '<button class="pbtn kill" title="End task">&#x2715;</button>' +
          '<button class="pbtn ice" title="' + (st.frozen.has(p.pid) ? "Thaw" : "Freeze") + '">' + (st.frozen.has(p.pid) ? "&#x2600;" : "&#x2744;") + "</button>" +
          '<button class="pbtn dir" title="Open file location">&#x2197;</button>' +
        "</span>";
      row.addEventListener("click", (e) => {
        const btn = e.target.closest(".pbtn");
        if (btn) {
          e.stopPropagation();
          if (btn.classList.contains("kill")) askKill(p);
          else if (btn.classList.contains("ice")) toggleFreeze(p);
          else if (btn.classList.contains("dir")) reveal(p);
          return;
        }
        st.selected = p.pid;
        render();
      });
      frag.appendChild(row);
    });
    body.innerHTML = "";
    body.appendChild(frag);
    updateBar();
    queueProcIcons(shown);
  }

  function current() {
    return st.list.find((p) => p.pid === st.selected) || null;
  }

  function updateBar() {
    const p = current();
    const has = !!p;
    ["btnReveal", "btnSuspend", "btnResume", "btnTree", "doKillBtn"].forEach((id) => {
      const el = $(id);
      if (el) el.disabled = !has || (p && (p.critical || p.selfHost));
    });
    if (!p) {
      $("procSel").textContent = "no process selected";
      $("procSel").className = "";
      return;
    }
    $("procSel").className = "";
    $("procSel").textContent = p.name + "  ·  pid " + p.pid + "  ·  " + fmtBytes(p.memBytes) + "  ·  " + p.threads + " threads";
  }

  function note(text, kind) {
    const el = $("procSel");
    el.className = "note" + (kind ? " " + kind : "");
    el.textContent = text;
    setTimeout(() => { if (el.textContent === text) updateBar(); }, 4200);
  }

  async function reveal(p) {
    if (!p.path) return note("this process hides its path (access denied)", "bad");
    try { await invoke("reveal_path", { path: p.path }); } catch (e) { note(String(e), "bad"); }
  }

  async function toggleFreeze(p) {
    const on = !st.frozen.has(p.pid);
    try {
      await invoke("suspend_process", { pid: p.pid, on: on });
      if (on) st.frozen.add(p.pid); else st.frozen.delete(p.pid);
      note((on ? "froze " : "thawed ") + p.name + " (pid " + p.pid + ")", "ok");
    } catch (e) {
      note("cannot " + (on ? "freeze " : "thaw ") + p.name + ": " + e, "bad");
    }
    render();
  }

  function askKill(p, tree) {
    st.pending = { pid: p.pid, name: p.name, tree: !!tree };
    $("killName").textContent = p.name;
    $("killPid").textContent = "· pid " + p.pid;
    $("killTree").checked = !!tree;
    $("killModal").classList.remove("hidden");
    $("killGo").focus();
  }

  function closeKill() {
    $("killModal").classList.add("hidden");
    st.pending = null;
  }

  async function doKill() {
    const job = st.pending;
    if (!job) return;
    const tree = $("killTree").checked;
    closeKill();
    try {
      const killed = await invoke("kill_process", { pid: job.pid, tree: tree });
      note("ended " + job.name + " — " + (killed && killed.length ? killed.length + " process(es) terminated" : "gone"), "ok");
    } catch (e) {
      note("kill refused: " + e, "bad");
    }
    st.frozen.delete(job.pid);
    st.selected = null;
    st.pendingRefresh = true;
    setTimeout(loadProcs, 250);
  }

  function wire() {
    document.addEventListener("keydown", (e) => {
      const procs = !$("viewProcs").classList.contains("hidden");
      if (!procs) return;
      if (e.key === "/" && document.activeElement !== $("procSearch")) {
        e.preventDefault();
        e.stopPropagation();
        $("procSearch").focus();
        $("procSearch").select();
      }
      if (e.key === "Escape" && !$("killModal").classList.contains("hidden")) closeKill();
    }, true);

    document.addEventListener("abu:tab", (e) => {
      if (e.detail === "procs") { loadProcs(); startAuto(); }
      else stopAuto();
    });

    $("procSearch").addEventListener("input", () => { st.query = $("procSearch").value; render(); });
    $("procSort").addEventListener("change", () => { st.sort = $("procSort").value; render(); });
    $("procRefresh").addEventListener("click", () => loadProcs());
    $("autoBtn").addEventListener("click", () => {
      st.auto = !st.auto;
      $("autoBtn").textContent = st.auto ? "PAUSE LIVE" : "RESUME LIVE";
      $("autoBtn").classList.toggle("on", st.auto);
      $("pfAuto").textContent = st.auto ? "2.5 s" : "paused";
    });
    document.querySelectorAll("#procFilters .pill").forEach((b) => {
      b.addEventListener("click", () => {
        st.filter = b.dataset.filter;
        document.querySelectorAll("#procFilters .pill").forEach((x) => x.classList.toggle("active", x === b));
        render();
      });
    });

    $("doKillBtn").addEventListener("click", () => { const p = current(); if (p) askKill(p); });
    $("btnTree").addEventListener("click", () => { const p = current(); if (p) askKill(p, true); });
    $("btnSuspend").addEventListener("click", () => { const p = current(); if (p) toggleFreeze(p); });
    $("btnResume").addEventListener("click", () => {
      const p = current();
      if (!p) return;
      if (!st.frozen.has(p.pid)) return note("this process is not frozen", "bad");
      toggleFreeze(p);
    });
    $("btnReveal").addEventListener("click", () => { const p = current(); if (p) reveal(p); });

    $("killGo").addEventListener("click", doKill);
    $("killCancel").addEventListener("click", closeKill);
    $("killCancelX").addEventListener("click", closeKill);
  }

  window.addEventListener("DOMContentLoaded", () => {
    if (!document.getElementById("viewProcs")) return;
    wire();
    if (!$("viewProcs").classList.contains("hidden")) { loadProcs(); startAuto(); }
    else stopAuto();
  });
  // Expose for the headless test harness.
  window.PROC_UI = { loadProcs: loadProcs, switchTab: switchTab, state: st, render: render };
})();
