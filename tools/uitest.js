"use strict";
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const ROOT = "C:\\Users\\ibnus\\code\\uninstaller";

function mkEl(id) {
  const el = {
    id: id || "",
    _html: "",
    textContent: "",
    value: "",
    checked: false,
    disabled: false,
    title: "",
    style: {},
    dataset: {},
    scrollTop: 0,
    scrollHeight: 100,
    children: [],
    _listeners: {},
    classList: {
      _s: new Set(),
      add(...c) { c.forEach((x) => this._s.add(x)); },
      remove(...c) { c.forEach((x) => this._s.delete(x)); },
      toggle(c, on) { if (on === undefined) { this._s.has(c) ? this._s.delete(c) : this._s.add(c); } else if (on) this._s.add(c); else this._s.delete(c); },
      contains(c) { return this._s.has(c); },
    },
    addEventListener(t, f) { (this._listeners[t] = this._listeners[t] || []).push(f); },
    appendChild(c) { if (c && c.__fragment) { c.children.forEach((x) => this.children.push(x)); c.children = []; return c; } this.children.push(c); if (c.__textOnly) this.textContent = c.textContent; return c; },
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); },
    querySelector(sel) {
      if (sel === "button") {
        const b = mkEl("btn");
        b.textContent = "DELETE KEY";
        return b;
      }
      return mkEl("q");
    },
    focus() {}, select() {},
    getContext() {
      const g = { fillRect() {}, scale() {}, createLinearGradient() { return { addColorStop() {} }; }, fillStyle: "", globalAlpha: 1 };
      return g;
    },
    clientWidth: 520,
    get className() { return Array.from(this.classList._s).join(" "); },
    set className(v) { this.classList._s = new Set(String(v).split(/\s+/).filter(Boolean)); },
    get innerHTML() { return this._html; },
    set innerHTML(v) {
      this._html = v;
      this.children = [];
      const n = (v.match(/<div /g) || []).length + (v.match(/<span /g) || []).length + (v.match(/<button/g) || []).length;
      for (let i = 0; i < Math.min(n, 40); i++) {
        const c = mkEl("child");
        c.textContent = "";
        this.children.push(c);
      }
    },
  };
  return el;
}

const registry = {};
function get(id) {
  if (!registry[id]) registry[id] = mkEl(id);
  return registry[id];
}

const calls = [];
const report = {
  appName: "Fixture App",
  ok: 5, failed: 0, skipped: 1, blocked: 0,
  bytesReclaimed: 1048576,
  durationMs: 870,
  rebootRequired: false,
  elevated: false,
  dryRun: false,
  queuedReboot: 2,
  restorePoint: "Restore Point 12",
  stillInstalled: false,
  residue: [],
  forced: true,
};
const ghostsFixture = [
  { id: "g1", name: "Old App", hive: "HKCU", arch: "x64", keyPath: "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\OLD", reason: "install folder missing", installLocation: "C:\\Gone" },
];
const appsFixture = [
  { id: "a1", name: "Zeta Tool", version: "2.0", publisher: "Zeta", estimatedSizeKb: 100, installDate: "2024-01-01", hive: "HKCU", keyPath: "k", arch: "x64", scope: "user", installLocation: "C:\\z" },
  { id: "a2", name: "alpha editor", version: "1.0", publisher: "Alpha", estimatedSizeKb: 5000, installDate: "2025-01-01", hive: "HKCU", keyPath: "k2", arch: "x64", scope: "user", installLocation: "C:\\a" },
  { id: "a3", name: "Mid App", publisher: "Mid", estimatedSizeKb: 0, hive: "HKLM", keyPath: "k3", arch: "x86", scope: "machine" },
];
const scanFixture = {
  targets: [
    { id: "t1", kind: "install", label: "Program Files", path: "C:\\Program Files\\App", detail: "dir", bytes: 2048, files: 3, exists: true, risk: "low" },
    { id: "t2", kind: "registry", label: "Uninstall key", path: "HKCU\\...", detail: "key", bytes: 0, files: 0, exists: true, risk: "low", arch: "x64" },
  ],
  totalBytes: 2048, totalFiles: 3, warnings: [], elapsedMs: 42,
  processes: [{ pid: 42, name: "app.exe", path: "C:\\Program Files\\App\\app.exe" }],
};
const verifyFixture = { keyPresent: false, installDirPresent: false, residue: [], processes: [] };

const sandbox = {
  console: { log() {}, warn() {}, error() {} },
  document: {
    getElementById: get,
    createElement: () => mkEl("new"),
    createDocumentFragment: () => { const f = mkEl("frag"); f.__fragment = true; return f; },
    querySelector: (sel) => get("sel:" + sel),
    addEventListener() {},
    activeElement: null,
  },
  window: {
    __TAURI__: {
      core: {
        invoke: async (cmd, args) => {
          calls.push({ cmd, args });
          if (cmd === "sys_info") return { host: "TESTHOST", user: "tester", freeBytes: 123456789, elevated: true };
          if (cmd === "list_apps" || cmd === "refresh_apps") return appsFixture;
          if (cmd === "scan_app") return scanFixture;
          if (cmd === "run_removal") return report;
          if (cmd === "verify_app") return verifyFixture;
          if (cmd === "list_ghosts") return ghostsFixture;
          if (cmd === "remove_ghost") return true;
          if (cmd === "export_report") return "C:\\Users\\x\\Desktop\\PURGE-Fixture.log";
          if (cmd === "refresh_shell") return null;
          return null;
        },
      },
      window: { getCurrentWindow: () => ({ minimize() {}, maximize() {}, unmaximize() {}, close() {}, isMaximized: async () => false }) },
      event: { listen: async () => () => {} },
    },
    addEventListener(t, f) { if (t === "DOMContentLoaded") sandbox.__domready = f; },
    devicePixelRatio: 1,
    requestAnimationFrame() { return 1; },
    cancelAnimationFrame() {},
  },
  setTimeout, clearTimeout, setInterval, clearInterval,
  requestAnimationFrame() { return 1; },
  cancelAnimationFrame() {},
  devicePixelRatio: 1,
  Math, Date, JSON, Number, String, Object, Array, RegExp, Promise, Error, Set, Map, parseInt, parseFloat, isNaN, Intl,
};
sandbox.globalThis = sandbox;
sandbox.window.document = sandbox.document;

const code = fs.readFileSync(path.join(ROOT, "ui", "app.js"), "utf8");
const api = {};
sandbox.__api = api;
const wrapped = code + "\n__api.boot = boot; __api.wire = wire; __api.selectApp = selectApp; __api.doScan = doScan; __api.doRemove = doRemove; __api.readOptions = readOptions; __api.sortApps = sortApps; __api.renderApps = renderApps; __api.openGhosts = openGhosts; __api.renderGhosts = renderGhosts; __api.exportLog = exportLog; __api.verifyAfter = verifyAfter; __api.renderVerify = renderVerify; __api.state = state; __api.onProgress = onProgress; __api.finish = finish; __api.openForce = openForce; __api.closeForce = closeForce; __api.closeOverlay = closeOverlay;";

async function main() {
  const results = [];
  const ok = (name, cond, extra) => results.push((cond ? "PASS " : "FAIL ") + name + (extra ? " :: " + extra : ""));
  vm.createContext(sandbox);
  vm.runInContext(wrapped, sandbox, { filename: "app.js" });
  ok("script parsed and evaluated", true);

  api.wire();
  ok("wire() bound without throwing", true);
  await sandbox.__domready();
  await new Promise((r) => setTimeout(r, 30));

  const s = api.state;
  ok("apps loaded", s.apps.length === 3, "count=" + s.apps.length);
  ok("appCount label", get("appCount").textContent === "3 targets", get("appCount").textContent);
  const list = get("appList");
  ok("list rendered 3 rows", list.children.length === 3, "rows=" + list.children.length);
  const firstName = list.children[0] && list.children[0].innerHTML;
  ok("default sort is name asc (alpha first)", /alpha editor/.test(firstName || ""), String(firstName).slice(0, 60));
  ok("row shows version and size", /v1\.0/.test(firstName || "") && /MB/.test(firstName || ""), String(firstName).slice(0, 120));

  s.sort = "size";
  api.renderApps();
  ok("size sort puts the 5000KB app first", /alpha editor/.test(get("appList").children[0].innerHTML), String(get("appList").children[0].innerHTML).slice(0, 40));

  const order = () => get("appList").children.map((el) => el.dataset.id).join(",");
  const chooseSort = (value) => { get("sortSel").value = value; get("sortSel")._listeners.change[0](); };
  chooseSort("name-desc");
  ok("sort control changes list to name descending", order() === "a1,a3,a2", order());
  chooseSort("date");
  ok("date newest first with missing last", order() === "a2,a1,a3", order());
  chooseSort("date-asc");
  ok("date oldest first with missing last", order() === "a1,a2,a3", order());
  chooseSort("size-asc");
  ok("size smallest first with unknown last", order() === "a1,a2,a3", order());
  chooseSort("publisher");
  ok("publisher sorts ascending", order() === "a2,a3,a1", order());
  const special = [
    { name: "B", publisher: null, installDate: "20241301", estimatedSizeKb: 0 },
    { name: "C", publisher: "same", installDate: "2024-02-29", estimatedSizeKb: 4 },
    { name: "A", publisher: "same", installDate: "20240229", estimatedSizeKb: 4 },
  ];
  s.sort = "date-asc";
  ok("invalid dates last and ties by name", api.sortApps(special).map((a) => a.name).join(",") === "A,C,B");
  s.sort = "publisher";
  ok("unknown publishers last and ties by name", api.sortApps(special).map((a) => a.name).join(",") === "A,C,B");
  ok("sorting leaves input order untouched", special.map((a) => a.name).join(",") === "B,C,A");
  get("search").value = "zeta";
  get("search")._listeners.input[0]();
  ok("sort operates on filtered list", order() === "a1", order());
  get("search").value = "";
  get("search")._listeners.input[0]();

  api.selectApp("a2");
  ok("selectApp sets stage name", get("appName").textContent === "alpha editor", get("appName").textContent);

  await api.doScan();
  ok("scan filled stats", get("statTraces").textContent === "2" && get("statFiles").textContent === "3", get("statTraces").textContent + "/" + get("statFiles").textContent);
  ok("targets rendered", get("targets").children.length === 2, "rows=" + get("targets").children.length);

  const o1 = api.readOptions(false);
  const o2 = api.readOptions(true);
  ok("readOptions force flag", o1.force === false && o2.force === true);
  ok("readOptions has createRestorePoint", "createRestorePoint" in o1);

  get("optDry").checked = true;
  await api.doRemove(false);
  await new Promise((r) => setTimeout(r, 20));
  ok("dry run headline", /SIMULATION/.test(get("ovHeading").textContent), get("ovHeading").textContent);
  ok("export button hidden only before run", get("ovExport").classList.contains("hidden") === false);

  get("optDry").checked = false;
  const before = calls.filter((c) => c.cmd === "verify_app").length;
  await api.doRemove(true);
  await new Promise((r) => setTimeout(r, 40));
  const after = calls.filter((c) => c.cmd === "verify_app").length;
  ok("verify_app invoked after a real purge", after === before + 1, "calls=" + after);
  ok("removal sent force=true", calls.filter((c) => c.cmd === "run_removal").pop().args.options.force === true);
  const vb = get("verify");
  ok("verify banner clean", vb.classList.contains("clean") && !vb.classList.contains("hidden"), vb.innerHTML.slice(0, 80));

  await api.exportLog();
  ok("export_report called", calls.some((c) => c.cmd === "export_report"), "n=" + calls.filter((c) => c.cmd === "export_report").length);

  await api.openGhosts();
  ok("ghost modal opened", !get("ghostModal").classList.contains("hidden"));
  ok("ghost rows rendered", get("ghostList").children.length >= 1, "rows=" + get("ghostList").children.length);
  ok("ghost count label", get("ghostCount").textContent === "(1)", get("ghostCount").textContent);

  api.openForce && (await api.openForce());
  ok("force modal open", !get("forceModal").classList.contains("hidden"), "name=" + get("forceName").textContent);
  api.closeForce();
  ok("force modal closed", get("forceModal").classList.contains("hidden"));

  api.onProgress({ index: 1, status: "ok", label: "install", path: "C:\\x\\y", bytesDone: 2048, detail: "" });
  ok("progress updates counter", get("ovCount").textContent === "1 / 2", get("ovCount").textContent);

  console.log(results.join("\n"));
  const fails = results.filter((r) => r.startsWith("FAIL")).length;
  console.log("\nTOTAL " + results.length + " checks, FAILURES " + fails);
  if (fails) process.exitCode = 1;
}
main().catch((e) => { console.log("HARNESS ERROR: " + (e && e.stack || e)); process.exit(1); });