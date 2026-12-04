"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");

function harness() {
  const elements = new Map(), calls = [], requests = [];
  let progressCb = null;
  function element(id) {
    const classes = new Set(
      ["updateModal", "updateBadge", "updateNotesWrap", "updateDownload", "updateInstall", "updateProgressWrap"].includes(id)
        ? ["hidden"]
        : []
    );
    const listeners = {};
    return {
      textContent: "",
      disabled: false,
      style: {},
      classList: {
        add(c) { classes.add(c); },
        remove(c) { classes.delete(c); },
        contains(c) { return classes.has(c); },
        toggle(c, force) {
          if (force === undefined) { classes.has(c) ? classes.delete(c) : classes.add(c); }
          else if (force) classes.add(c);
          else classes.delete(c);
        },
      },
      addEventListener(event, fn) { listeners[event] = fn; },
      focus() {},
      click() { return listeners.click && listeners.click(); },
      key(key) { return listeners.keydown && listeners.keydown({ key }); },
    };
  }
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, element(id));
      return elements.get(id);
    },
  };
  const window = {
    __TAURI__: {
      core: {
        invoke(cmd) {
          calls.push(cmd);
          return new Promise((resolve, reject) => requests.push({ cmd, resolve, reject }));
        },
      },
      event: {
        listen(name, fn) {
          if (name === "update:progress") progressCb = fn;
          return Promise.resolve(() => {});
        },
      },
    },
  };
  vm.runInNewContext(readFileSync(require("node:path").join(__dirname, "updates.js"), "utf8"), {
    window, document, Promise, Number, String, Math,
  });
  return {
    elements, calls, requests,
    emitProgress: (payload) => progressCb && progressCb({ payload }),
    get: id => document.getElementById(id),
  };
}

const flush = () => new Promise(resolve => setImmediate(resolve));
const response = {
  current_version: "1.0.0",
  latest_version: "1.1.0",
  update_available: true,
  release_notes: "<img onerror=alert(1)>\nFixed",
};

test("startup auto-opens popup on update, renders text-only changelog, and supports in-app install", async () => {
  const h = harness();
  await flush();
  assert.deepEqual(h.calls, ["check_for_updates"]);
  assert.equal(h.get("updateModal").classList.contains("hidden"), true);

  h.requests.shift().resolve(response);
  await flush();

  // Auto-popup + badge + install button shown
  assert.equal(h.get("updateBadge").classList.contains("hidden"), false);
  assert.equal(h.get("updateModal").classList.contains("hidden"), false);
  assert.equal(h.get("updateInstall").classList.contains("hidden"), false);
  assert.equal(h.get("updateNotes").textContent, response.release_notes);

  // Dismiss closes popup & hides badge
  h.get("updateClose").click();
  assert.equal(h.get("updateModal").classList.contains("hidden"), true);
  assert.equal(h.get("updateBadge").classList.contains("hidden"), true);

  // Reopen & test website fallback failure handling
  h.get("updateOpen").click();
  h.get("updateDownload").click();
  assert.equal(h.calls[1], "open_update_download");
  h.requests.shift().resolve(false);
  await flush();
  assert.match(h.get("updateStatus").textContent, /Could not open/);

  // Test in-app download & install with live progress
  h.get("updateInstall").click();
  assert.equal(h.calls[2], "install_update");
  h.emitProgress({ phase: "downloading", downloadedBytes: 2 * 1024 * 1024, totalBytes: 4 * 1024 * 1024, percent: 50 });
  assert.equal(h.get("updateProgressWrap").classList.contains("hidden"), false);
  assert.equal(h.get("updateBarFill").style.width, "50%");
  assert.equal(h.get("updatePct").textContent, "50%");

  h.requests.shift().resolve({ ok: true, version: "1.1.0", method: "in_place", message: "Update installed — restarting…" });
  await flush();
  assert.match(h.get("updateStatus").textContent, /restarting/i);
});

test("offline and malformed manual checks report error; later check recovers", async () => {
  const h = harness();
  await flush();
  h.requests.shift().reject("offline");
  await flush();
  assert.equal(h.get("updateModal").classList.contains("hidden"), true);

  h.get("updateOpen").click();
  h.get("updateCheck").click();
  await flush();
  h.requests.shift().resolve({ update_available: true });
  await flush();
  assert.match(h.get("updateStatus").textContent, /Could not check/);

  h.get("updateCheck").click();
  await flush();
  h.requests.shift().resolve({ ...response, update_available: false });
  await flush();
  assert.match(h.get("updateStatus").textContent, /up to date/);
  assert.equal(h.get("updateDownload").classList.contains("hidden"), true);
  assert.equal(h.get("updateInstall").classList.contains("hidden"), true);
});

test("dismissal while startup pending stays dismissed; manual joins pending", async () => {
  const h = harness();
  await flush();
  h.get("updateOpen").click();
  h.get("updateCheck").click();
  assert.equal(h.calls.length, 1);
  h.get("updateClose").click();
  h.requests.shift().resolve(response);
  await flush();
  assert.equal(h.get("updateBadge").classList.contains("hidden"), true);
  assert.equal(h.get("updateModal").classList.contains("hidden"), true);
});
