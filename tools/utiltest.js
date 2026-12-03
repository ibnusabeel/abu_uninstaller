"use strict";
// Headless verification of ui/utility.js across all 5 Utility modes:
// presets, tweaks, cleaner, bloat, boost.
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
    for (const k of Object.keys(this.attrs)) {
      if (k.startsWith("data-")) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        this.dataset[camel] = this.attrs[k];
      }
    }
    this.id = this.attrs.id || "";
    this.children = [];
    this.parent = null;
    this.listeners = {};
    this._text = "";
    this._html = "";
    this.checked = false;
    this.disabled = false;
    this.value = "";
    this.style = {};
    this.scrollTop = 0;
    this.scrollHeight = 0;
  }
  get className() { return Array.from(this.classList.s).join(" "); }
  set className(v) { this.classList = new Cls(v); }
  get textContent() { return this._text; }
  set textContent(v) { this._text = String(v); this.children = []; }
  get childNodes() { return this.children; }
  get firstChild() { return this.children[0] || null; }
  get innerHTML() { return this._html; }
  set innerHTML(v) { this._html = String(v || ""); }
  getAttribute(k) { return this.attrs[k] || null; }
  appendChild(c) { c.parent = this; this.children.push(c); return c; }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); return c; }
  addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
  fire(type, ev) {
    const e = Object.assign({ target: this, preventDefault() {}, stopPropagation() {}, currentTarget: this }, ev || {});
    (this.listeners[type] || []).forEach((f) => f(e));
  }
}

const DOC = {
  _ids: new Map(),
  _navBtns: [],
  _tweakCats: [],
  _bloatFilters: [],
  getElementById(id) {
    if (!this._ids.has(id)) this._ids.set(id, new El("div", { id }));
    return this._ids.get(id);
  },
  createElement(tag) { return new El(tag); },
  querySelectorAll(sel) {
    if (sel === "#utilNav .util-nav-btn") return this._navBtns;
    if (sel === "#tweakCats .pill") return this._tweakCats;
    if (sel === "#bloatFilters .pill") return this._bloatFilters;
    return [];
  },
  _docListeners: {},
  addEventListener(t, f) { (this._docListeners[t] = this._docListeners[t] || []).push(f); },
  dispatch(t, ev) { (this._docListeners[t] || []).forEach((f) => f(ev || {})); },
};
const byId = (id) => DOC.getElementById(id);

const html = fs.readFileSync(path.join(ROOT, "ui", "index.html"), "utf8");
for (const m of html.matchAll(/<[^>]*id="([^"]+)"[^>]*>/g)) {
  const tag = m[0];
  const el = byId(m[1]);
  const cm = /class="([^"]*)"/.exec(tag);
  if (cm) el.className = cm[1];
  if (/\sdisabled/.test(tag)) el.disabled = true;
  if (/\schecked/.test(tag)) el.checked = true;
}
DOC._navBtns = ["presets", "tweaks", "cleaner", "bloat", "boost"].map((m) => new El("button", { class: "util-nav-btn", "data-umode": m }));
DOC._tweakCats = ["all", "visual", "privacy", "performance", "power", "storage", "network", "tasks"].map((c) => new El("button", { class: "pill", "data-cat": c }));
DOC._bloatFilters = ["bloat", "all", "ms", "third"].map((f) => new El("button", { class: "pill", "data-bfilter": f }));

const TWEAKS = [
  { id: "visual_fx_perf", category: "visual", title: "BEST PERFORMANCE VISUAL EFFECTS", desc: "animations off", impact: "high", risk: "low", needsAdmin: false, applied: false, current: "default" },
  { id: "disable_widgets", category: "visual", title: "DISABLE WIDGETS", desc: "stops widgets", impact: "high", risk: "low", needsAdmin: true, applied: true, current: "disabled" },
  { id: "disable_hibernation", category: "power", title: "DISABLE HIBERNATION", desc: "free hiberfil", impact: "high", risk: "medium", needsAdmin: true, applied: false, current: "enabled" },
  { id: "disable_mem_compression", category: "performance", title: "DISABLE RAM COMPRESSION", desc: "high ram", impact: "medium", risk: "medium", needsAdmin: true, applied: false, current: "on" },
];
const CLEAN = [
  { id: "user_temp", category: "temp", title: "USER TEMP FILES", desc: "%TEMP%", bytes: 500 * 1024 * 1024, files: 120, needsAdmin: false, defaultChecked: true, paths: ["C:\\Temp"] },
  { id: "recycle_bin", category: "temp", title: "RECYCLE BIN", desc: "Recycle Bin", bytes: 50 * 1024 * 1024, files: 4, needsAdmin: false, defaultChecked: false, paths: ["Recycle Bin"] },
];
const APPX = [
  { name: "Clipchamp.Clipchamp", fullName: "Clipchamp.Clipchamp_1.0_x64__abc", version: "1.0", publisher: "Clipchamp", label: "Clipchamp Video Editor", desc: "Preinstalled", bloat: true, microsoft: false },
  { name: "Microsoft.Paint", fullName: "Microsoft.Paint_1.0_x64__abc", version: "1.0", publisher: "Microsoft", label: "Paint", desc: "Paint", bloat: false, microsoft: true },
];
const CALLS = [];

const tauri = {
  core: {
    invoke(cmd, args) {
      CALLS.push({ cmd, args });
      if (cmd === "sys_info") return Promise.resolve({ elevated: true });
      if (cmd === "list_tweaks") return Promise.resolve(TWEAKS.map((x) => Object.assign({}, x)));
      if (cmd === "apply_tweak") {
        const t = TWEAKS.find((x) => x.id === args.id);
        if (t && !args.dryRun) t.applied = !args.revert;
        return Promise.resolve({ id: args.id, title: t.title, action: args.revert ? "revert" : "apply", ok: true, message: args.dryRun ? "dry run ok" : "applied", applied: t.applied });
      }
      if (cmd === "apply_tweak_batch") {
        return Promise.resolve(args.ids.map((id) => {
          const t = TWEAKS.find((x) => x.id === id);
          if (t && !args.dryRun) t.applied = true;
          return { id, title: t ? t.title : id, action: "apply", ok: true, message: "ok", applied: true };
        }));
      }
      if (cmd === "scan_cleaner") return Promise.resolve(CLEAN.map((x) => Object.assign({}, x)));
      if (cmd === "run_cleaner") return Promise.resolve({
        totalBytesFreed: 500 * 1024 * 1024, totalFilesRemoved: 120, totalSkipped: 2, dryRun: !!args.dryRun, durationMs: 42,
        items: [{ id: "user_temp", title: "USER TEMP FILES", ok: true, bytesFreed: 500 * 1024 * 1024, filesRemoved: 120, skipped: 2, message: "removed 120 files" }],
      });
      if (cmd === "list_appx") return Promise.resolve(APPX.map((x) => Object.assign({}, x)));
      if (cmd === "remove_appx") return Promise.resolve(args.packages.map((p) => ({ name: p.name, fullName: p.fullName, ok: true, message: args.dryRun ? "dry run" : "removed + deprovisioned" })));
      if (cmd === "memory_status") return Promise.resolve({ totalBytes: 16 * 1024 ** 3, availBytes: 6 * 1024 ** 3, usedBytes: 10 * 1024 ** 3, loadPct: 62, pageTotalBytes: 20 * 1024 ** 3, pageAvailBytes: 11 * 1024 ** 3 });
      if (cmd === "trim_ram") return Promise.resolve({
        before: { totalBytes: 16 * 1024 ** 3, availBytes: 6 * 1024 ** 3, usedBytes: 10 * 1024 ** 3, loadPct: 62, pageTotalBytes: 20 * 1024 ** 3, pageAvailBytes: 11 * 1024 ** 3 },
        after: { totalBytes: 16 * 1024 ** 3, availBytes: 8 * 1024 ** 3, usedBytes: 8 * 1024 ** 3, loadPct: 50, pageTotalBytes: 20 * 1024 ** 3, pageAvailBytes: 13 * 1024 ** 3 },
        trimmedProcesses: 84, skippedProcesses: 9, freedBytes: 2 * 1024 ** 3,
      });
      if (cmd === "compact_os_status") return Promise.resolve({ enabled: true, statusText: "The system is in the Compact state." });
      if (cmd === "run_quick_action") return Promise.resolve({ id: args.id, ok: true, message: "action ok", detail: "done" });
      return Promise.resolve(null);
    },
  },
};

const sandbox = {
  window: {
    __TAURI__: tauri,
    UTIL_SUITE: null,
    _winListeners: {},
    addEventListener(t, fn) { (this._winListeners[t] = this._winListeners[t] || []).push(fn); },
    dispatch(t) { (this._winListeners[t] || []).forEach((fn) => fn({ type: t })); },
  },
  document: DOC,
  console,
  setTimeout: (f) => { if (typeof f === "function") f(); return 0; },
  clearTimeout: () => {},
  setInterval: () => 0,
  clearInterval: () => {},
  Date, Promise, String, Number, JSON, Math,
};
sandbox.window.document = DOC;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(ROOT, "ui", "utility.js"), "utf8"), sandbox, { filename: "utility.js" });
const U = sandbox.window.UTIL_SUITE;

const res = { pass: 0, fail: 0 };
function check(name, cond, extra) {
  if (cond) { res.pass++; console.log("PASS  " + name); }
  else { res.fail++; console.log("FAIL  " + name + (extra ? " -> " + extra : "")); }
}
const flush = () => new Promise((r) => setTimeout(r, 0));

(async function () {
  sandbox.window.dispatch("DOMContentLoaded");
  await flush(); await flush();
  check("UTIL_SUITE exposed", !!U && typeof U.showMode === "function");
  check("initial memory loaded", byId("navBadgeBoost").textContent === "62%", byId("navBadgeBoost").textContent);

  // Switch to tweaks
  U.showMode("tweaks");
  await flush(); await flush();
  check("tweaks pane shown", !byId("utilPaneTweaks").classList.contains("hidden") && byId("utilPanePresets").classList.contains("hidden"));
  check("tweaks loaded & rendered", /BEST PERFORMANCE VISUAL EFFECTS/.test(byId("tweakRows").innerHTML));
  check("tweaks badge shows applied/total", byId("navBadgeTweaks").textContent === "1/4", byId("navBadgeTweaks").textContent);

  // Apply safe bundle (should only include low-risk unapplied visual_fx_perf)
  await U.runTweakBundle("safe");
  const batchCall = CALLS.filter((c) => c.cmd === "apply_tweak_batch").pop();
  check("safe bundle targets low-risk unapplied only", batchCall && batchCall.args.ids.length === 1 && batchCall.args.ids[0] === "visual_fx_perf", JSON.stringify(batchCall));
  check("max bundle skips disable_mem_compression", (await U.runTweakBundle("max"), CALLS.filter((c) => c.cmd === "apply_tweak_batch").pop().args.ids.indexOf("disable_mem_compression") < 0));

  // Switch to cleaner
  U.showMode("cleaner");
  await flush(); await flush();
  check("cleaner pane shown", !byId("utilPaneCleaner").classList.contains("hidden"));
  check("cleaner scans and defaults checked", U.state.cleanChecked.user_temp === true && U.state.cleanChecked.recycle_bin === false);
  check("cleaner total formatted", /550 MB/.test(byId("clStatTotal").textContent), byId("clStatTotal").textContent);
  await U.runCleaner();
  check("cleaner runs selected targets", CALLS.some((c) => c.cmd === "run_cleaner" && c.args.ids.length === 1 && c.args.ids[0] === "user_temp"));
  check("cleaner tracks session freed bytes", U.state.cleanFreedTotal === 500 * 1024 * 1024);

  // Switch to bloat
  U.showMode("bloat");
  await flush(); await flush();
  check("bloat pane shown & filters bloat by default", /Clipchamp Video Editor/.test(byId("bloatRows").innerHTML) && !/Microsoft\.Paint/.test(byId("bloatRows").innerHTML));
  byId("bloatSelBloat").fire("click");
  check("select all bloat checks bloatware", U.state.appxChecked["Clipchamp.Clipchamp_1.0_x64__abc"] === true);
  await U.removeSelectedAppx();
  const appxCall = CALLS.filter((c) => c.cmd === "remove_appx").pop();
  check("remove_appx sends selected package with deprovision", appxCall && appxCall.args.packages.length === 1 && appxCall.args.deprovision === true, JSON.stringify(appxCall));

  // Switch to boost
  U.showMode("boost");
  await flush(); await flush();
  check("boost pane shown", !byId("utilPaneBoost").classList.contains("hidden"));
  check("CompactOS badge reflects enabled state", byId("compactOsBadge").textContent === "COMPACT ON", byId("compactOsBadge").textContent);
  await U.doTrimRam();
  check("trim RAM updates live load to 50%", byId("ramLoad").textContent === "50%" && /2\.00 GB/.test(byId("boostStatus").textContent), byId("boostStatus").textContent);
  await U.doQuickAction("flush_dns", "Flush DNS");
  check("quick action invoked", CALLS.some((c) => c.cmd === "run_quick_action" && c.args.id === "flush_dns"));

  console.log("\nTOTAL " + (res.pass + res.fail) + " checks, FAILURES " + res.fail);
  process.exit(res.fail ? 1 : 0);
})();
