"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");
function harness() {
  const elements = new Map(), calls = [], requests = [];
  function element(id) {
    const classes = new Set(["updateModal", "updateBadge", "updateNotesWrap", "updateDownload"].includes(id) ? ["hidden"] : []);
    const listeners = {};
    return { textContent: "", disabled: false, classList: {
      add(c) { classes.add(c); }, remove(c) { classes.delete(c); }, contains(c) { return classes.has(c); },
      toggle(c, force) { if (force) classes.add(c); else classes.delete(c); }
    }, addEventListener(event, fn) { listeners[event] = fn; }, focus() {}, click() { return listeners.click(); }, key(key) { return listeners.keydown({ key }); } };
  }
  const document = { getElementById(id) { if (!elements.has(id)) elements.set(id, element(id)); return elements.get(id); } };
  const window = { __TAURI__: { core: { invoke(cmd) { calls.push(cmd); return new Promise((resolve, reject) => requests.push({ resolve, reject })); } } } };
  vm.runInNewContext(readFileSync(require("node:path").join(__dirname, "updates.js"), "utf8"), { window, document, Promise });
  return { elements, calls, requests, get: id => document.getElementById(id) };
}
const flush = () => new Promise(resolve => setImmediate(resolve));
const response = { current_version: "1.0.0", latest_version: "1.1.0", update_available: true, release_notes: "<img onerror=alert(1)>\nFixed" };
test("startup is asynchronous; notification and text-only changelog; dismissal", async () => {
  const h = harness(); await flush(); assert.deepEqual(h.calls, ["check_for_updates"]);
  h.requests.shift().resolve(response); await flush();
  assert.equal(h.get("updateBadge").classList.contains("hidden"), false);
  h.get("updateOpen").click(); assert.equal(h.get("updateNotes").textContent, response.release_notes);
  h.get("updateClose").click(); assert.equal(h.get("updateBadge").classList.contains("hidden"), true);
  h.get("updateOpen").click(); h.get("updateDownload").click();
  assert.equal(h.calls[1], "open_update_download"); h.requests.shift().resolve(false); await flush();
  assert.match(h.get("updateStatus").textContent, /Could not open/);
});
test("offline and malformed manual checks report error; later check recovers", async () => {
  const h = harness(); await flush(); h.requests.shift().reject("offline"); await flush();
  h.get("updateOpen").click(); h.get("updateCheck").click(); await flush();
  h.requests.shift().resolve({ update_available: true }); await flush();
  assert.match(h.get("updateStatus").textContent, /Could not check/);
  h.get("updateCheck").click(); await flush(); h.requests.shift().resolve({...response, update_available:false}); await flush();
  assert.match(h.get("updateStatus").textContent, /up to date/);
  assert.equal(h.get("updateDownload").classList.contains("hidden"), true);
});
test("dismissal while startup pending stays dismissed; manual joins pending", async () => {
  const h = harness(); await flush(); h.get("updateOpen").click(); h.get("updateCheck").click();
  assert.equal(h.calls.length, 1); h.get("updateClose").click(); h.requests.shift().resolve(response); await flush();
  assert.equal(h.get("updateBadge").classList.contains("hidden"), true);
});
