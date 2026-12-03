
"use strict";
// Headless verification of ui/services.js against a minimal DOM stub.
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

class Cls {
  constructor(v) { this.s = new Set(String(v || "").split(/\s+/).filter(Boolean)); }
  add() { for (const c of arguments) this.s.add(c); }
  remove() { for (const c of arguments) this.s.delete(c); }
  toggle(c, on) { if (on === undefined) { this.s.has(c) ? this.s.delete(c) : this.s.add(c); } else if (on) this.s.add(c); else this.s.delete(c); }
  contains(c) { return this.s.has(c); }
}

class El {
  constructor(tag, attrs) {
    this.tag = tag || "div";
    this.classList = new Cls(attrs && attrs.class);
    this.attrs = attrs || {};
    this.dataset = {};
    for (const k of Object.keys(this.attrs)) if (k.indexOf("data-") === 0) this.dataset[k.slice(5)] = this.attrs[k];
    this.id = this.attrs.id || "";
    this.children = [];
    this.parent = null;
    this.listeners = {};
    this._text = "";
    this._html = "";
    this.checked = false;
    this.disabled = false;
    this.value = "";
    this.title = this.attrs.title || "";
    this.scrollTop = 0;
    this.scrollHeight = 0;
  }
  get className() { return Array.from(this.classList.s).join(" "); }
  set className(v) { this.classList = new Cls(v); }
  get textContent() { return this._text; }
  set textContent(v) { this._text = String(v); this.children = []; }
  get childNodes() { return this.children; }
  get firstChild() { return this.children[0] || null; }
  get innerHTML() { return this.children.map(serialize).join(""); }
  set innerHTML(v) {
    this._html = String(v || "");
    this.children = [];
    parseInto(this, this._html);
  }
  appendChild(c) { c.parent = this; this.children.push(c); return c; }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; }
  addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
  fire(type, ev) {
    const e = Object.assign({ target: this, preventDefault() {}, stopPropagation() {}, currentTarget: this }, ev || {});
    (this.listeners[type] || []).forEach((f) => f(e));
  }
  closest(sel) {
    const cls = sel.replace(/^\./, "");
    let n = this;
    while (n) { if (n.classList.contains(cls)) return n; n = n.parent; }
    return null;
  }
  querySelectorAll(sel) { return collect(this, sel); }
  focus() {} select() {}
}

function serialize(el) {
  if (el.tag === "#text") return el._text;
  const attrs = Object.assign({}, el.attrs, el.className ? { class: el.className } : {});
  return "<" + el.tag + Object.keys(attrs).map((k) => " " + k + '="' + attrs[k] + '"').join("") + ">" + (el.children.length ? el.innerHTML : el._text) + "</" + el.tag + ">";
}

// ---- tiny html parser (well-formed markup only) ----
const TAG = /^<([a-zA-Z0-9]+)((?:\s+[a-zA-Z0-9_:-]+(?:="[^"]*")?)*)\s*\/?>/;
const ATTR = /([a-zA-Z0-9_:-]+)(?:="([^"]*)")?/g;
function parseInto(parent, html) {
  let i = 0;
  const stack = [parent];
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    if (lt < 0) { pushText(stack[stack.length - 1], html.slice(i)); break; }
    if (lt > i) pushText(stack[stack.length - 1], html.slice(i, lt));
    if (html.startsWith("</", lt)) {
      const gt = html.indexOf(">", lt);
      if (stack.length > 1) stack.pop();
      i = gt + 1;
      continue;
    }
    const m = TAG.exec(html.slice(lt));
    if (!m) { pushText(stack[stack.length - 1], html.slice(lt, lt + 1)); i = lt + 1; continue; }
    const attrs = {};
    let a;
    ATTR.lastIndex = 0;
    while ((a = ATTR.exec(m[2] || ""))) attrs[a[1]] = a[2] === undefined ? "" : a[2];
    const el = new El(m[1], attrs);
    const parentEl = stack[stack.length - 1];
    el.parent = parentEl;
    parentEl.children.push(el);
    i = lt + m[0].length;
    if (!/\/>$/.test(m[0])) stack.push(el);
  }
}
function pushText(parent, text) {
  if (!text) return;
  const t = new El("#text");
  t._text = text;
  t.parent = parent;
  parent.children.push(t);
}

function collect(root, sel) {
  const out = [];
  const cls = sel.split(".").filter(Boolean);
  (function walk(n) {
    for (const c of n.children) {
      if (c.tag !== "#text" && cls.every((k) => c.classList.contains(k))) out.push(c);
      walk(c);
    }
  })(root);
  return out;
}

const DOC = {
  activeElement: null,
  _ids: new Map(),
  tabs: [],
  pills: [],
  getElementById(id) {
    if (!this._ids.has(id)) this._ids.set(id, new El("div", { id: id }));
    return this._ids.get(id);
  },
  createElement(tag) { return new El(tag); },
  querySelectorAll(sel) {
    if (sel === "#tabs .tab") return this.tabs;
    if (sel === "#svcFilters .pill") return this.pills;
    if (sel === "#svcRows .svc-row") return collect(this.getElementById("svcRows"), ".svc-row");
    if (sel === "#utilList .util-item") return collect(this.getElementById("utilList"), ".util-item");
    if (sel === "#procFilters .pill") return [];
    return [];
  },
  _docListeners: {},
  addEventListener(t, f) { (this._docListeners[t] = this._docListeners[t] || []).push(f); },
  dispatch(type, ev) { (this._docListeners[type] || []).forEach((f) => f(Object.assign({ target: null, preventDefault() {}, stopPropagation() {} }, ev || {}))); },
};
const byId = (id) => DOC.getElementById(id);

// seed ids/classes from the real markup so nothing is null
const html = fs.readFileSync(path.join(ROOT, "ui", "index.html"), "utf8");
for (const m of html.matchAll(/<[^>]*id="([^"]+)"[^>]*>/g)) {
  const tag = m[0];
  const el = byId(m[1]);
  const cm = /class="([^"]*)"/.exec(tag);
  if (cm) el.className = cm[1];
  if (/\sdisabled/.test(tag)) el.disabled = true;
}
DOC.tabs = ["apps", "procs", "services", "utility"].map((t) => new El("button", { class: "tab", "data-tab": t }));
DOC.pills = ["all", "running", "stopped", "auto", "disabled"].map((f) => new El("button", { class: "pill", "data-filter": f }));

const results = { pass: 0, fail: 0 };
function check(name, cond, extra) {
  if (cond) { results.pass++; console.log("PASS  " + name); }
  else { results.fail++; console.log("FAIL  " + name + (extra ? "  -> " + extra : "")); }
}

const SERVICES = [
  { name: "wuauserv", display: "Windows Update", status: "stopped", start: "manual", image: "C:\\Windows\\system32\\svchost.exe -k netsvcs", desc: "Enables detection of updates" },
  { name: "WinDefend", display: "Microsoft Defender Antivirus Service", status: "running", start: "auto", image: "C:\\ProgramData\\Microsoft\\Windows Defender\\MsMpEng.exe", desc: "AV engine" },
  { name: "Spooler", display: "Print Spooler", status: "running", start: "auto", image: "C:\\Windows\\System32\\spoolsv.exe", desc: "print jobs" },
  { name: "DiagTrack", display: "Connected User Experiences", status: "running", start: "auto", image: "C:\\Windows\\System32\\svchost.exe -k utcsvc", desc: "telemetry" },
  { name: "RemoteRegistry", display: "Remote Registry", status: "stopped", start: "disabled", image: "C:\\Windows\\system32\\svchost.exe -k regsvc", desc: "remote reg" },
  { name: "RpcSs", display: "Remote Procedure Call", status: "running", start: "auto", image: "C:\\Windows\\system32\\svchost.exe -k rpcss", desc: "COM" },
  { name: "WSearch", display: "Windows Search", status: "running", start: "delayed", image: "C:\\Windows\\system32\\SearchIndexer.exe /Embedding", desc: "indexer" }
];

const PRESETS = [
  { id: "update", title: "WINDOWS UPDATE", blurb: "Stops the patch pipeline.", risk: "medium", note: "No patches.", items: [
    { name: "wuauserv", label: "Windows Update", why: "downloads patches", action: "disable" },
    { name: "bits", label: "Background Transfer", why: "queues downloads", action: "manual" }
  ] },
  { id: "defender", title: "WINDOWS DEFENDER", blurb: "Real-time scanning.", risk: "high", note: "Tamper Protection.", items: [
    { name: "WinDefend", label: "Defender", why: "scans files", action: "disable" }
  ] }
];

const CALLS = [];
let progressHandler = null;
let serviceMode = "ok";
let presetMode = "ok";
let listMode = "ok";
let elevation = false;

const tauri = {
  core: {
    invoke(cmd, args) {
      CALLS.push({ cmd: cmd, args: args });
      if (cmd === "sys_info") return Promise.resolve({ elevated: elevation });
      if (cmd === "list_services") return listMode === "deny" ? Promise.reject("list unavailable") : Promise.resolve(SERVICES.map((s) => Object.assign({}, s)));
      if (cmd === "set_service") {
        if (serviceMode === "deny") return Promise.reject("Access is denied.");
        return Promise.resolve(args.action === "stop" ? "stop request accepted; check status" : "startup: " + args.action);
      }
      if (cmd === "service_presets") return Promise.resolve(PRESETS);
      if (cmd === "apply_service_preset") {
        if (presetMode === "deny") return Promise.reject("administrator rights are required");
        const p = PRESETS.find((x) => x.id === args.id);
        const out = p.items.map((i, index) => ({ name: i.name, label: i.label, action: i.action, ok: !(presetMode === "partial" && index === 1), message: presetMode === "partial" && index === 1 ? "Access denied" : "startup: " + i.action }));
        if (presetMode === "incomplete") out.pop();
        out.forEach((r) => { if (progressHandler) progressHandler({ payload: r }); });
        return Promise.resolve(out);
      }
      if (cmd === "elevate") return Promise.resolve(true);
      return Promise.resolve(null);
    }
  },
  event: { listen: (name, fn) => { progressHandler = fn; return Promise.resolve(() => { progressHandler = null; }); } }
};

const sandbox = {
  window: {
    __TAURI__: tauri,
    SVC_UI: null,
    _winListeners: {},
    addEventListener(t, fn) { (this._winListeners[t] = this._winListeners[t] || []).push(fn); },
    dispatch(t) { (this._winListeners[t] || []).forEach((fn) => fn({ type: t })); },
  },
  document: DOC,
  console: console,
  setTimeout: (f) => { if (typeof f === "function") f(); return 0; },
  clearTimeout: () => {},
  setInterval: () => 0,
  clearInterval: () => {},
  Date: Date,
  Promise: Promise,
  String: String,
  Number: Number,
  JSON: JSON,
  Math: Math,
};
sandbox.window.document = DOC;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, "ui", "services.js"), "utf8"), sandbox, { filename: "services.js" });
const UI = sandbox.window.SVC_UI;

(async function run() {
  check("DOMContentLoaded wired", (sandbox.window._winListeners.DOMContentLoaded || []).length === 1);
  sandbox.window.dispatch("DOMContentLoaded");
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));

  check("SVC_UI exposed", !!UI && typeof UI.render === "function" && typeof UI.loadServices === "function");
  check("services loaded at boot", UI.state.list.length === 7, "n=" + UI.state.list.length);
  check("presets loaded at boot", UI.state.presets.length === 2, "n=" + UI.state.presets.length);

  const rows = () => collect(byId("svcRows"), ".svc-row");
  check("rows rendered", rows().length === 7, "rows=" + rows().length);
  check("tab badge count", byId("svcTabCount").textContent === "7", byId("svcTabCount").textContent);
  check("rail total", byId("svcTotal").textContent === "7", byId("svcTotal").textContent);
  check("rail running", byId("svcRunning").textContent === "5", byId("svcRunning").textContent);
  check("rail disabled", byId("svcDisabled").textContent === "1", byId("svcDisabled").textContent);
  check("stats line", /7 of 7 services/.test(byId("svcStats").textContent), byId("svcStats").textContent);

  const first = rows().find((r) => r.dataset.name === "wuauserv");
  check("row shows display name", /Windows Update/.test(first.innerHTML), first.innerHTML.slice(0, 80));
  check("row shows machine name", /wuauserv/.test(first.innerHTML));
  check("row shows startup chip", /chip manual/.test(first.innerHTML));
  check("row state class", first.children[0].classList.contains("stopped"), first.children[0].className);

  UI.state.filter = "running";
  UI.render();
  check("filter running", rows().length === 5, "rows=" + rows().length);
  UI.state.filter = "disabled";
  UI.render();
  check("filter disabled", rows().length === 1 && /RemoteRegistry/.test(rows()[0].innerHTML));
  UI.state.filter = "all";
  UI.state.query = "defender";
  UI.render();
  check("query filter", rows().length === 1 && /WinDefend/.test(rows()[0].innerHTML));
  UI.state.query = "";
  UI.render();

  UI.select("Spooler");
  check("selection marks row", rows().filter((r) => r.classList.contains("sel")).length === 1);
  check("selection label", /Spooler/.test(byId("svcSel").textContent) && /running/.test(byId("svcSel").textContent), byId("svcSel").textContent);
  check("action buttons enabled", byId("svcStop").disabled === false);

  // critical guard: RpcSs may not be stopped
  UI.select("RpcSs");
  const before = CALLS.length;
  byId("svcStop").fire("click");
  check("critical service refused", CALLS.length === before, "calls=" + (CALLS.length - before));
  check("refusal explains why", /required for Windows/.test(byId("svcNote").textContent), byId("svcNote").textContent);

  // normal stop goes through
  UI.select("Spooler");
  byId("svcStop").fire("click");
  await new Promise((r) => setTimeout(r, 0));
  const stopCall = CALLS.filter((c) => c.cmd === "set_service").pop();
  check("stop invokes set_service", stopCall && stopCall.args.name === "Spooler" && stopCall.args.action === "stop", JSON.stringify(stopCall));
  check("stop reports success", /request accepted/.test(byId("svcNote").textContent), byId("svcNote").textContent);

  // disable asks first
  byId("svcDisable").fire("click");
  check("disable opens confirm", !byId("utilModal").classList.contains("hidden"));
  check("confirm names the service", /Print Spooler/.test(byId("utilWarn").innerHTML), byId("utilWarn").innerHTML.slice(0, 90));
  byId("utilGo").fire("click");
  await new Promise((r) => setTimeout(r, 0));
  const disCall = CALLS.filter((c) => c.cmd === "set_service").pop();
  check("confirm applies disable", disCall && disCall.args.action === "disabled", JSON.stringify(disCall));
  check("modal closed after apply", byId("utilModal").classList.contains("hidden"));

  // denied by the OS
  serviceMode = "deny";
  UI.select("Spooler");
  byId("svcStop").fire("click");
  await new Promise((r) => setTimeout(r, 0));
  check("denied change reported", /Access is denied/.test(byId("svcNote").textContent), byId("svcNote").textContent);
  serviceMode = "ok";

  // ---------------- utility tab
  const items = () => collect(byId("utilList"), ".util-item");
  check("preset list rendered", items().length === 2, "n=" + items().length);
  check("first preset selected", UI.state.presetId === "update", UI.state.presetId);
  check("preset title", byId("utilTitle").textContent === "WINDOWS UPDATE", byId("utilTitle").textContent);
  check("preset meta shows risk", /medium risk/i.test(byId("utilMeta").innerHTML), byId("utilMeta").innerHTML);
  const irows = () => collect(byId("utilItems"), ".util-item-row");
  check("preset items rendered", irows().length === 2, "n=" + irows().length);
  check("item shows live state", /stopped/.test(irows()[0].innerHTML), irows()[0].innerHTML.slice(0, 120));
  check("item shows action", /DISABLE/.test(irows()[0].innerHTML));

  UI.selectPreset("defender");
  check("high risk note styled", byId("utilNote").classList.contains("high"), byId("utilNote").className);
  check("no misleading restore shortcut", !/id="utilRestore"/.test(html));
  check("defender protection guidance is honest", /may block/.test(byId("utilNote").textContent) && !/turn it off/i.test(byId("utilNote").textContent));
  UI.selectPreset("update");

  // dry run never needs the modal or admin
  byId("utilDry").fire("click");
  check("dry run toggles on", UI.state.dry === true && /ON/.test(byId("utilDry").textContent), byId("utilDry").textContent);
  check("mode line follows", byId("utilMode").textContent === "dry run", byId("utilMode").textContent);
  byId("utilApply").fire("click");
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
  const dryCall = CALLS.filter((c) => c.cmd === "apply_service_preset").pop();
  check("dry run calls the engine", dryCall && dryCall.args.dryRun === true, JSON.stringify(dryCall));
  check("dry run skips the modal", byId("utilModal").classList.contains("hidden"));
  check("console logs each item", /wuauserv/.test(byId("utilConsole").innerHTML) && /bits/.test(byId("utilConsole").innerHTML));
  check("console reports the tally", /2 of 2 planned/.test(byId("utilConsole").innerHTML), byId("utilConsole").innerHTML.slice(-160));

  // live apply without admin: refused locally, nothing invoked
  byId("utilDry").fire("click");
  UI.setElevation(false);
  const beforeLive = CALLS.length;
  byId("utilApply").fire("click");
  await new Promise((r) => setTimeout(r, 0));
  check("not elevated shows the admin bar", !byId("utilAdmin").classList.contains("hidden"));
  check("not elevated invokes nothing", CALLS.length === beforeLive, "calls=" + (CALLS.length - beforeLive));
  check("status explains the refusal", /not elevated/.test(byId("utilStatus").textContent), byId("utilStatus").textContent);

  // elevated: confirm, then apply
  UI.setElevation(true);
  check("admin bar hidden when elevated", byId("utilAdmin").classList.contains("hidden"));
  check("rights label", byId("utilRights").textContent === "ADMIN", byId("utilRights").textContent);
  byId("utilApply").fire("click");
  check("live apply opens confirm", !byId("utilModal").classList.contains("hidden"));
  check("confirm lists the services", /wuauserv/.test(byId("utilWarn").innerHTML) && /bits/.test(byId("utilWarn").innerHTML));
  byId("utilGo").fire("click");
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
  const liveCall = CALLS.filter((c) => c.cmd === "apply_service_preset").pop();
  check("live apply runs without dryRun", liveCall && liveCall.args.dryRun === false, JSON.stringify(liveCall));
  check("last run stamped", /:/.test(byId("utilLast").textContent), byId("utilLast").textContent);
  check("status reports applied", /2 of 2 reported successful/.test(byId("utilStatus").textContent), byId("utilStatus").textContent);

  // engine failure surfaces
  presetMode = "deny";
  byId("utilApply").fire("click");
  byId("utilGo").fire("click");
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
  check("engine error surfaces", /failed|administrator/.test(byId("utilStatus").textContent), byId("utilStatus").textContent);
  presetMode = "partial";
  byId("utilApply").fire("click");
  byId("utilGo").fire("click");
  await new Promise((r) => setTimeout(r, 0));
  check("partial failure is counted", /1 of 2 reported successful/.test(byId("utilStatus").textContent));
  check("per-item failure is shown", /Access denied/.test(byId("utilConsole").innerHTML));
  presetMode = "incomplete";
  byId("utilApply").fire("click");
  byId("utilGo").fire("click");
  await new Promise((r) => setTimeout(r, 0));
  check("missing results are not reported as success", /incomplete or invalid/.test(byId("utilStatus").textContent));
  presetMode = "ok";
  listMode = "deny";
  await UI.loadServices();
  check("failed listing clears stale selection", UI.state.list.length === 0 && byId("svcStop").disabled);
  check("failed listing does not claim service absent", /state unavailable/.test(byId("utilItems").innerHTML));
  listMode = "ok";
  await UI.loadServices();
  UI.state.sort = "state";
  check("state sort puts running first", UI.visible()[0].status === "running");
  UI.state.sort = "startup";
  check("startup sort puts automatic first", UI.visible()[0].start === "auto");
  UI.select("RpcSs");
  const beforeManual = CALLS.length;
  byId("svcManual").fire("click");
  check("critical manual change refused", CALLS.length === beforeManual);
  check("service and preset rows keyboard focusable", /tabindex="0"/.test(byId("svcRows").innerHTML) && /tabindex="0"/.test(byId("utilList").innerHTML));
  const keyboardService = rows().find((r) => r.dataset.name === "Spooler");
  byId("svcRows").fire("keydown", { key: "Enter", target: keyboardService });
  check("keyboard selects service", UI.state.selected === "Spooler");
  const keyboardPreset = items().find((r) => r.dataset.id === "defender");
  byId("utilList").fire("keydown", { key: " ", target: keyboardPreset });
  check("keyboard selects preset", UI.state.presetId === "defender");
  check("dry run does not claim a change was applied", /preview only/.test(byId("utilConsole").innerHTML));

  console.log("");
  console.log("TOTAL " + (results.pass + results.fail) + " checks, FAILURES " + results.fail);
  process.exit(results.fail ? 1 : 0);
})();
