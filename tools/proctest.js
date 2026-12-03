
"use strict";
// Headless verification of ui/procs.js against a minimal DOM stub.
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const ROOT = "C:\\Users\\ibnus\\code\\uninstaller";

function clsOf(el) { return el ? Array.from(el.classList.s).join(" ") : "(null)"; }

class Cls {
  constructor() { this.s = new Set(); }
  add() { for (const c of arguments) this.s.add(c); }
  remove() { for (const c of arguments) this.s.delete(c); }
  toggle(c, on) {
    if (on === undefined) { this.s.has(c) ? this.s.delete(c) : this.s.add(c); }
    else if (on) this.s.add(c); else this.s.delete(c);
  }
  contains(c) { return this.s.has(c); }
}

class El {
  constructor(id, tag) {
    this.id = id || ""; this.tag = tag || "div";
    this.classList = new Cls(); this.children = []; this.parent = null;
    this.dataset = {}; this.style = {}; this.listeners = {};
    this._text = ""; this._html = "";
    this.checked = false; this.disabled = false; this.value = ""; this.title = "";
  }
  get className() { return Array.from(this.classList.s).join(" "); }
  set className(v) { this.classList.s = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get textContent() { return this._text; }
  set textContent(v) { this._text = String(v); this.children = []; }
  get innerHTML() { return this._html; }
  set innerHTML(v) {
    this._html = String(v);
    this.children = [];
    if (!v) return;
    // Minimal tag parse so row-injected buttons are clickable in the stub.
    for (const m of this._html.matchAll(/<(span|button|em|i|b)\s[^>]*class="([^"]+)"/g)) {
      const child = new El("", m[1]);
      child.className = m[2];
      child.parent = this;
      this.children.push(child);
    }
  }
  appendChild(c) {
    if (c && c.__frag) { c.children.forEach((x) => { x.parent = this; this.children.push(x); }); c.children = []; return c; }
    c.parent = this; this.children.push(c); return c;
  }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); }
  addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
  focus() { DOC.activeElement = this; }
  select() {}
  fire(type, ev) { (this.listeners[type] || []).forEach((f) => f(Object.assign({ target: this, stopPropagation() {}, preventDefault() {} }, ev || {}))); }
  closest(sel) {
    let n = this;
    while (n) {
      const ok = sel.split(".").filter(Boolean).every((c) => n.classList.contains(c));
      if (ok) return n;
      n = n.parent;
    }
    return null;
  }
}

const DOC = {
  activeElement: null,
  _ids: new Map(),
  tabs: [],
  pills: [],
  getElementById(id) {
    if (!this._ids.has(id)) this._ids.set(id, new El(id));
    return this._ids.get(id);
  },
  createElement(tag) { return new El("", tag); },
  createDocumentFragment() { const f = new El("", "#frag"); f.__frag = true; return f; },
  querySelector(sel) {
    const m = /data-tab="([^"]+)"/.exec(sel);
    if (m) return this.tabs.find((t) => t.dataset.tab === m[1]) || null;
    return null;
  },
  querySelectorAll(sel) {
    if (sel.indexOf("#tabs .tab") === 0) return this.tabs;
    if (sel.indexOf("#procFilters .pill") === 0) return this.pills;
    return [];
  },
  addEventListener(t, f) { (this._docListeners[t] = this._docListeners[t] || []).push(f); },
  _docListeners: {},
  dispatch(type, ev) { (this._docListeners[type] || []).forEach((f) => f(Object.assign({ target: null, preventDefault() {}, stopPropagation() {} }, ev || {}))); },
};
const byId = (id) => DOC.getElementById(id);

// ids + classes declared in index.html -> seed the stub so nothing is null
const html = fs.readFileSync(ROOT + "\\ui\\index.html", "utf8");
for (const m of html.matchAll(/<[^>]*id="([^"]+)"[^>]*>/g)) {
  const tag = m[0];
  const el = byId(m[1]);
  const cm = /class="([^"]*)"/.exec(tag);
  if (cm) el.className = cm[1];
  if (/disabled/.test(tag)) el.disabled = true;
}
DOC.tabs = ["apps", "procs"].map((t) => { const e = new El("tab-" + t); e.className = "tab"; e.dataset.tab = t; return e; });
DOC.pills = ["all", "apps", "system", "frozen"].map((f) => { const e = new El("pill-" + f); e.className = "pill"; e.dataset.filter = f; return e; });

const CALLS = [];
const results = { pass: 0, fail: 0 };
function check(name, cond, extra) {
  if (cond) { results.pass++; console.log("PASS  " + name); }
  else { results.fail++; console.log("FAIL  " + name + (extra ? "  -> " + extra : "")); }
}

const procs = [
  { pid: 4128, ppid: 1, name: "chrome.exe", path: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", memBytes: 812345678, cpuMs: 18400, threads: 42, handles: 910, critical: false, selfHost: false },
  { pid: 9820, ppid: 4128, name: "msedgewebview2.exe", path: "C:\\Program Files (x86)\\Microsoft\\EdgeWebView\\Application\\120.0\\msedgewebview2.exe", memBytes: 344555666, cpuMs: 4200, threads: 24, handles: 501, critical: false, selfHost: false },
  { pid: 724, ppid: 4, name: "lsass.exe", path: "C:\\Windows\\System32\\lsass.exe", memBytes: 12455999, cpuMs: 900, threads: 9, handles: 700, critical: true, selfHost: false },
  { pid: 3312, ppid: 724, name: "svchost.exe", path: "C:\\Windows\\System32\\svchost.exe", memBytes: 58222111, cpuMs: 1200, threads: 14, handles: 340, critical: false, selfHost: false },
  { pid: 15020, ppid: 1, name: "Adobe Illustrator.exe", path: "C:\\Program Files\\Adobe\\Adobe Illustrator 2025\\Support Files\\Contents\\Windows\\Illustrator.exe", memBytes: 1930000000, cpuMs: 66000, threads: 61, handles: 1500, critical: false, selfHost: false },
  { pid: 16990, ppid: 15020, name: "CEPHtmlEngine.exe", path: "C:\\Program Files\\Adobe\\Adobe Illustrator 2025\\Support Files\\Contents\\Windows\\CEPHtmlEngine.exe", memBytes: 210000000, cpuMs: 3200, threads: 12, handles: 240, critical: false, selfHost: false },
  { pid: 20440, ppid: 1, name: "AbuUninstaller.exe", path: "C:\\Users\\ibnus\\code\\uninstaller\\target\\debug\\AbuUninstaller.exe", memBytes: 88000000, cpuMs: 1500, threads: 18, handles: 300, critical: false, selfHost: true },
  { pid: 17700, ppid: 1, name: "7zG.exe", path: "C:\\Program Files\\7-Zip\\7zG.exe", memBytes: 41000000, cpuMs: 500, threads: 6, handles: 120, critical: false, selfHost: false }
];
let killMode = "ok";
const tauri = {
  core: {
    invoke(cmd, args) {
      CALLS.push({ cmd: cmd, args: args });
      if (cmd === "list_processes") return Promise.resolve(procs.map((p) => Object.assign({}, p)));
      if (cmd === "suspend_process") return Promise.resolve(true);
      if (cmd === "reveal_path") return Promise.resolve(true);
      if (cmd === "kill_process") {
        if (killMode === "deny") return Promise.reject("owning process needed: Access is denied. (0x80070005)");
        return Promise.resolve([args.pid]);
      }
      return Promise.resolve(null);
    }
  },
  event: { listen: () => Promise.resolve(function () {}) }
};

const sandbox = {
  window: {
    __TAURI__: tauri,
    PROC_UI: null,
    _winListeners: {},
    addEventListener(t, fn) { (this._winListeners[t] = this._winListeners[t] || []).push(fn); },
    dispatch(t) { (this._winListeners[t] || []).forEach((fn) => fn({ type: t })); },
  },
  document: DOC,
  console: console,
  setTimeout: () => 0,
  clearTimeout: () => {},
  setInterval: () => 0,
  clearInterval: () => {},
  Date: Date,
  performance: require("node:perf_hooks").performance,
  Math: Math,
  Map: Map,
  Set: Set,
  Promise: Promise,
  String: String,
  Number: Number,
  JSON: JSON,
};
sandbox.window.document = DOC;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(ROOT + "\\ui\\procs.js", "utf8"), sandbox, { filename: "procs.js" });
const UI = sandbox.window.PROC_UI;
check("DOMContentLoaded wired", (sandbox.window._winListeners.DOMContentLoaded || []).length === 1, "listeners=" + (sandbox.window._winListeners.DOMContentLoaded || []).length);
sandbox.window.dispatch("DOMContentLoaded");

(async function run() {
  check("PROC_UI exposed", !!UI && typeof UI.loadProcs === "function" && typeof UI.switchTab === "function");
  check("viewProcs starts hidden", byId("viewProcs").classList.contains("hidden"), clsOf(byId("viewProcs")));

  UI.switchTab("procs");
  check("switchTab shows procs view", !byId("viewProcs").classList.contains("hidden"));
  check("switchTab hides uninstall view", byId("viewApps").classList.contains("hidden"));
  check("tab state follows switch", DOC.tabs[1].classList.contains("active") && !DOC.tabs[0].classList.contains("active"));

  await UI.loadProcs();
  const rows = () => byId("procRows").children;
  const pidOf = (r) => String(r.dataset.pid);
  check("rows rendered", rows().length === 8, "rows=" + rows().length);
  check("rail total", byId("pfCount").textContent === "8", byId("pfCount").textContent);
  check("stats line", /8 \/ 8 processes/.test(byId("procStats").textContent), byId("procStats").textContent);
  check("tab badge count", byId("procCount").textContent === "8", byId("procCount").textContent);
  check("rail memory", /GB|MB/.test(byId("pfMem").textContent), byId("pfMem").textContent);
  check("sort by mem defaults", pidOf(rows()[0]) === "15020", "first pid=" + rows()[0].dataset.pid);

  const rowHtml = (pid) => rows().find((r) => pidOf(r) === String(pid)).innerHTML;
  check("critical badge", /pbadge crit/.test(rowHtml(724)) && /critical/.test(rowHtml(724)));
  check("self badge", /pbadge self/.test(rowHtml(20440)) && /this app/.test(rowHtml(20440)));
  check("row shows mem + threads", /1\.80 GB/.test(rowHtml(15020)) && /61/.test(rowHtml(15020)));
  check("row hides long path with title", /ppath" title=/.test(rowHtml(15020)));

  UI.state.query = "chrome";
  UI.render();
  check("search filters rows", rows().length === 1 && /chrome\.exe/.test(rows()[0].innerHTML), "rows=" + rows().length);
  UI.state.query = "724";
  UI.render();
  check("search by pid and parent pid", rows().length === 2, "rows=" + rows().length);
  UI.state.query = "";

  UI.state.filter = "system";
  UI.render();
  check("system filter", rows().length === 2, "rows=" + rows().length);
  UI.state.filter = "apps";
  UI.render();
  check("apps filter excludes system", rows().length === 6, "rows=" + rows().length);
  UI.state.filter = "frozen";
  UI.render();
  check("frozen filter empty state", /no process matches/.test(byId("procRows").innerHTML), byId("procRows").innerHTML);
  UI.state.filter = "all";

  UI.state.sort = "pid";
  UI.render();
  check("sort by pid", pidOf(rows()[0]) === "724", "first=" + rows()[0].dataset.pid);
  UI.state.sort = "name";
  UI.render();
  check("sort by name", pidOf(rows()[0]) === "17700", "first=" + rows()[0].dataset.pid);
  UI.state.sort = "mem";
  UI.render();

  // freeze via the per-row button
  const chromeRow = rows().find((r) => pidOf(r) === "4128");
  const iceBtn = chromeRow.children.find((c) => c.classList.contains("pbtn") && c.classList.contains("ice"));
  check("ice button present", !!iceBtn);
  chromeRow.fire("click", { target: iceBtn });
  await new Promise((r) => setImmediate(r));
  const susp = CALLS.filter((c) => c.cmd === "suspend_process").pop();
  check("freeze invokes suspend_process", susp && susp.args.pid === 4128 && susp.args.on === true, JSON.stringify(susp));
  check("frozen pid tracked", UI.state.frozen.has(4128));
  UI.render();
  const frozenRow = rows().find((r) => pidOf(r) === "4128");
  check("frozen row styled + badge", /class="pt-row proc frozen"/.test("class=\"" + frozenRow.className + "\"") || /frozen/.test(frozenRow.className), frozenRow.className);
  check("frozen badge html", /pbadge ice/.test(frozenRow.innerHTML));
  const iceBtn2 = frozenRow.children.find((c) => c.classList.contains("pbtn") && c.classList.contains("ice"));
  frozenRow.fire("click", { target: iceBtn2 });
  await new Promise((r) => setImmediate(r));
  const thaw = CALLS.filter((c) => c.cmd === "suspend_process").pop();
  check("thaw invokes suspend_process off", thaw && thaw.args.on === false, JSON.stringify(thaw));
  check("thawed pid untracked", !UI.state.frozen.has(4128));

  // kill flow through the modal
  UI.switchTab("procs");
  UI.state.sort = "mem";
  UI.render();
  const adobeRow = rows().find((r) => pidOf(r) === "15020");
  adobeRow.fire("click", { target: adobeRow.children.find((c) => c.classList.contains("kill")) });
  check("kill opens modal", !byId("killModal").classList.contains("hidden"));
  check("modal names target", byId("killName").textContent === "Adobe Illustrator.exe" && /15020/.test(byId("killPid").textContent));
  byId("killTree").checked = true;
  byId("killGo").fire("click");
  await new Promise((r) => setImmediate(r));
  const kill = CALLS.filter((c) => c.cmd === "kill_process").pop();
  check("kill invokes kill_process tree", kill && kill.args.pid === 15020 && kill.args.tree === true, JSON.stringify(kill));
  check("modal closed after kill", byId("killModal").classList.contains("hidden"));
  check("kill note ok", /^ended Adobe Illustrator\.exe/.test(byId("procSel").textContent) && byId("procSel").classList.contains("ok"), byId("procSel").textContent + " | " + byId("procSel").className);

  // refusal path
  killMode = "deny";
  UI.state.query = "lsass";
  UI.render();
  const lRow = rows()[0];
  lRow.fire("click", { target: lRow.children.find((c) => c.classList.contains("kill")) });
  byId("killGo").fire("click");
  await new Promise((r) => setImmediate(r));
  check("refusal surfaced as bad note", /kill refused: .*Access is denied/.test(byId("procSel").textContent) && byId("procSel").classList.contains("bad"), byId("procSel").textContent + " | " + byId("procSel").className);
  killMode = "ok";
  UI.state.query = "";

  // selection + action bar guards
  UI.render();
  const crit = rows().find((r) => pidOf(r) === "724");
  crit.fire("click", { target: crit });
  check("critical row selectable", UI.state.selected === 724);
  check("critical disables kill button", byId("doKillBtn").disabled === true && byId("btnSuspend").disabled === true);
  check("action bar describes selection", /lsass\.exe.*pid 724/.test(byId("procSel").textContent), byId("procSel").textContent);
  const normal = rows().find((r) => pidOf(r) === "3312");
  normal.fire("click", { target: normal });
  check("normal row enables kill button", byId("doKillBtn").disabled === false);

  // keyboard: escape closes modal, slash focuses search
  const nb = rows().find((r) => pidOf(r) === "3312");
  nb.fire("click", { target: nb.children.find((c) => c.classList.contains("kill")) });
  check("modal open before escape", !byId("killModal").classList.contains("hidden"));
  DOC.dispatch("keydown", { key: "Escape" });
  check("escape closes modal", byId("killModal").classList.contains("hidden"));
  DOC.dispatch("keydown", { key: "/" });
  check("slash focuses search", DOC.activeElement && DOC.activeElement.id === "procSearch");

  console.log("");
  console.log("TOTAL " + (results.pass + results.fail) + " checks, PASS " + results.pass + ", FAIL " + results.fail);
  process.exit(results.fail ? 1 : 0);
})().catch((e) => { console.log("HARNESS ERROR " + (e && e.stack || e)); process.exit(2); });