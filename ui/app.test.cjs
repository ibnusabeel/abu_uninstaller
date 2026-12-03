"use strict";

// Run with: node --test ui/app.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");

function makeHarness(handlers) {
  const elements = new Map();
  const calls = [];
  const storage = new Map();

  function makeEl(id) {
    const hiddenByDefault = [
      "stageApp", "verify", "overlay", "ovClose", "ovExport",
      "forceModal", "ghostModal", "ghostDeleteAll", "batchBar", "toast",
    ].includes(id);
    const classes = new Set(hiddenByDefault ? ["hidden"] : []);
    const listeners = {};
    const el = {
      id: id || "",
      dataset: {},
      value: "",
      checked: ["optUninstaller", "optKill", "optSecure", "optRegistry"].includes(id),
      disabled: false,
      textContent: "",
      innerHTML: "",
      style: {},
      children: [],
      options: id === "sortSel" ? [{ value: "name" }, { value: "size" }] : [],
      classList: {
        add(...cs) { cs.forEach((c) => classes.add(c)); },
        remove(...cs) { cs.forEach((c) => classes.delete(c)); },
        contains(c) { return classes.has(c); },
        toggle(c, force) {
          if (force === undefined) {
            if (classes.has(c)) classes.delete(c); else classes.add(c);
          } else if (force) classes.add(c);
          else classes.delete(c);
        },
      },
      addEventListener(ev, fn) { listeners[ev] = fn; },
      click() { return listeners.click && listeners.click({ target: el, stopPropagation() {} }); },
      appendChild(child) {
        if (child && child._isFrag) {
          this.children.push(...child.children);
        } else {
          this.children.push(child);
        }
        return child;
      },
      removeChild(child) {
        const i = this.children.indexOf(child);
        if (i >= 0) this.children.splice(i, 1);
      },
      querySelector() { return makeEl(""); },
      querySelectorAll() { return []; },
      getContext() { return null; },
    };
    return el;
  }

  const ovBody = makeEl("ovBodyEl");
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, makeEl(id));
      return elements.get(id);
    },
    createElement(tag) { return makeEl(tag); },
    createDocumentFragment() {
      const f = makeEl("frag");
      f._isFrag = true;
      return f;
    },
    querySelector(sel) {
      if (sel === ".ov-body") return ovBody;
      return null;
    },
    querySelectorAll() { return []; },
    addEventListener() {},
  };

  const window = {
    __TAURI__: {
      core: {
        async invoke(cmd, args) {
          calls.push({ cmd, args });
          if (handlers[cmd]) return handlers[cmd](args);
          return null;
        },
      },
      window: {
        getCurrentWindow() {
          return { minimize() {}, maximize() {}, unmaximize() {}, close() {}, async isMaximized() { return false; } };
        },
      },
      event: {
        async listen() { return () => {}; },
      },
    },
    addEventListener() {},
    devicePixelRatio: 1,
  };

  const localStorage = {
    getItem(k) { return storage.has(k) ? storage.get(k) : null; },
    setItem(k, v) { storage.set(k, String(v)); },
  };

  vm.runInNewContext(readFileSync(join(__dirname, "app.js"), "utf8"), {
    window,
    document,
    localStorage,
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    Date,
    Set,
    Array,
    Number,
    String,
    Math,
    Promise,
  });

  return { ui: window.APP_UI, calls, get: (id) => document.getElementById(id), ovBody };
}

const APP_A = {
  id: "HKCU-x64-AppA",
  name: "Alpha App",
  version: "1.0",
  publisher: "Acme",
  installLocation: "C:\\Apps\\Alpha",
  scope: "user",
  arch: "x64",
  hive: "HKCU",
  keyPath: "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\AppA",
  isMsi: false,
  estimatedSizeKb: 50 * 1024,
};

const APP_B = {
  id: "HKLM-x64-AppB",
  name: "Beta Suite",
  version: "2.4",
  publisher: "BigCorp",
  installLocation: "C:\\Program Files\\Beta",
  scope: "machine",
  arch: "x64",
  hive: "HKLM",
  keyPath: "SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\AppB",
  isMsi: true,
  estimatedSizeKb: 250 * 1024,
};

test("uninstall immediately removes app from sidebar via refresh_apps and clears stage on close", async () => {
  let installed = [APP_A, APP_B];
  let scanCalls = 0;

  const h = makeHarness({
    sys_info: () => ({ host: "TEST", user: "u", freeBytes: 1024 * 1024, elevated: true }),
    list_apps: () => installed.slice(),
    refresh_apps: () => installed.slice(),
    scan_app: ({ id }) => {
      scanCalls++;
      if (!installed.some((a) => a.id === id)) throw new Error("app not found");
      return {
        targets: [
          { id: "t0", kind: "install", label: "INSTALL", path: "C:\\Apps\\Alpha", detail: "", bytes: 4096, files: 2, exists: true, risk: "normal" },
          { id: "t1", kind: "registry", label: "UNINSTALL KEY", path: "HKCU\\Software\\Alpha", detail: "", bytes: 0, files: 1, exists: true, risk: "elevated" },
        ],
        totalBytes: 4096,
        totalFiles: 3,
        warnings: [],
        elapsedMs: 12,
        processes: [],
      };
    },
    run_removal: ({ id }) => {
      installed = installed.filter((a) => a.id !== id);
      return {
        appName: "Alpha App",
        ok: 2,
        failed: 0,
        skipped: 0,
        blocked: 0,
        bytesReclaimed: 4096,
        durationMs: 50,
        elevated: true,
        rebootRequired: false,
        stillInstalled: false,
        queuedReboot: 0,
        dryRun: false,
      };
    },
    verify_app: () => ({ keyPresent: false, installDirPresent: false, residue: [], processes: [] }),
  });

  await h.ui.boot();
  assert.equal(h.ui.state.apps.length, 2);

  h.ui.selectApp(APP_A.id);
  await h.ui.doScan();
  assert.equal(scanCalls, 1);

  await h.ui.doRemove(false);

  // Must call verify_app AND refresh_apps (never rely on stale list_apps cache).
  const refreshAfterRemove = h.calls.filter((c) => c.cmd === "refresh_apps");
  assert.ok(refreshAfterRemove.length >= 1, "expected refresh_apps after removal");
  assert.equal(h.ui.state.apps.length, 1, "removed app must leave state.apps immediately");
  assert.equal(h.ui.state.apps[0].id, APP_B.id);
  assert.equal(h.get("appCount").textContent, "1 targets");
  assert.match(h.get("verify").innerHTML, /VERIFIED CLEAN/);

  // Closing the overlay must clear selection to stageEmpty and NOT rescan the deleted app.
  await h.ui.closeOverlay();
  assert.equal(scanCalls, 1, "must not call scan_app on an already-removed app");
  assert.equal(h.ui.state.selectedId, null);
  assert.equal(h.get("stageApp").classList.contains("hidden"), true);
  assert.equal(h.get("stageEmpty").classList.contains("hidden"), false);
});

test("dry run keeps app in sidebar without refreshing registry", async () => {
  const installed = [APP_A, APP_B];
  const h = makeHarness({
    sys_info: () => ({ host: "TEST", user: "u", freeBytes: 1000, elevated: true }),
    list_apps: () => installed.slice(),
    refresh_apps: () => installed.slice(),
    scan_app: () => ({
      targets: [{ id: "t0", kind: "install", label: "INSTALL", path: "C:\\Apps\\Alpha", detail: "", bytes: 100, files: 1, exists: true, risk: "normal" }],
      totalBytes: 100, totalFiles: 1, warnings: [], elapsedMs: 5, processes: [],
    }),
    run_removal: () => ({
      appName: "Alpha App", ok: 0, failed: 0, skipped: 1, blocked: 0,
      bytesReclaimed: 100, durationMs: 10, elevated: true, rebootRequired: false, dryRun: true,
    }),
  });

  await h.ui.boot();
  h.ui.selectApp(APP_A.id);
  await h.ui.doScan();
  h.get("optDry").checked = true;
  await h.ui.doRemove(false);
  await h.ui.closeOverlay();

  assert.equal(h.calls.filter((c) => c.cmd === "refresh_apps").length, 0);
  assert.equal(h.ui.state.apps.length, 2);
  assert.equal(h.ui.state.selectedId, APP_A.id);
});

test("scope filter, batch uninstall, and deleteAllGhosts refresh sidebar cleanly", async () => {
  let installed = [APP_A, APP_B];
  const ghosts = [
    { id: APP_A.id, name: APP_A.name, hive: "HKCU", arch: "x64", keyPath: APP_A.keyPath, reason: "install folder is gone" },
  ];

  const h = makeHarness({
    sys_info: () => ({ host: "TEST", user: "u", freeBytes: 2048, elevated: true }),
    list_apps: () => installed.slice(),
    refresh_apps: () => installed.slice(),
    list_ghosts: () => ghosts.slice(),
    remove_ghost: ({ keyPath }) => {
      installed = installed.filter((a) => a.keyPath !== keyPath);
      return true;
    },
    scan_app: ({ id }) => ({
      targets: [{ id: "t0", kind: "install", label: "INSTALL", path: "C:\\Apps\\" + id, detail: "", bytes: 500, files: 1, exists: true, risk: "normal" }],
      totalBytes: 500, totalFiles: 1, warnings: [], elapsedMs: 5, processes: [],
    }),
    run_removal: ({ id }) => {
      installed = installed.filter((a) => a.id !== id);
      return {
        appName: id, ok: 1, failed: 0, skipped: 0, blocked: 0,
        bytesReclaimed: 500, durationMs: 10, elevated: true, rebootRequired: false, dryRun: false,
      };
    },
  });

  await h.ui.boot();

  // Scope filters
  h.ui.state.scopeFilter = "msi";
  h.ui.applyFilter();
  assert.deepEqual(h.ui.state.filtered.map((a) => a.id), [APP_B.id]);
  assert.equal(h.get("appCount").textContent, "1 / 2 targets");

  h.ui.state.scopeFilter = "large";
  h.ui.applyFilter();
  assert.deepEqual(h.ui.state.filtered.map((a) => a.id), [APP_B.id]);

  h.ui.state.scopeFilter = "all";
  h.ui.applyFilter();

  // Ghost bulk delete refreshes sidebar
  await h.ui.openGhosts();
  await h.ui.deleteAllGhosts();
  assert.equal(h.ui.state.apps.length, 1);
  assert.equal(h.ui.state.apps[0].id, APP_B.id);

  // Batch uninstall removes remaining selected app
  h.ui.toggleBatchMode(false);
  h.ui.toggleBatchItem(APP_B.id);
  await h.ui.doBatchRemove();
  assert.equal(h.ui.state.apps.length, 0);
  assert.equal(h.ui.state.batchMode, false);
});
