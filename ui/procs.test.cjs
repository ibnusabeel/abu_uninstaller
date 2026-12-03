"use strict";

// Run with: node ui/procs.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");

function harness() {
  let now = 0, rows = [];
  const elements = new Map();
  function element() {
    return {
      dataset: {}, children: [], textContent: "", innerHTML: "",
      classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } },
      addEventListener() {}, appendChild(child) { this.children.push(child); },
    };
  }
  const document = {
    getElementById(id) { if (!elements.has(id)) elements.set(id, element()); return elements.get(id); },
    createElement: element,
    createDocumentFragment: element,
    querySelector() { return null; },
    querySelectorAll() { return []; },
    addEventListener() {},
  };
  const window = {
    __TAURI__: { core: { invoke: async () => rows } },
    addEventListener() {},
  };
  vm.runInNewContext(readFileSync(join(__dirname, "procs.js"), "utf8"), {
    window, document, performance: { now: () => now }, setTimeout, setInterval, clearInterval,
  });
  return {
    ui: window.PROC_UI, elements,
    sample(at, snapshot) { now = at; rows = snapshot; return window.PROC_UI.loadProcs(); },
    rendered() {
      const children = elements.get("procRows").children;
      return children[children.length - 1].children;
    },
  };
}
function proc(pid, cpuMs, createdAtTicks) {
  return { pid, name: "p" + pid, path: "", ppid: 0, cpuMs, createdAtTicks, memBytes: 0, threads: 1 };
}

test("interval samples are stable, sorted by usage, and exclude invalid identities", async () => {
  const h = harness();
  await h.sample(1000, [proc(1, 0, "a"), proc(2, 100, "b"), proc(3, 0, null), proc(4, 200, "old"), proc(5, 100, "e")]);
  assert.equal(h.rendered()[0].innerHTML.includes("<em>—</em>"), true);
  await h.sample(2000, [proc(1, 500, "a"), proc(2, 200, "b"), proc(3, 10, null), proc(4, 800, "new"), proc(5, 50, "e"), proc(6, 100, "f")]);
  const state = h.ui.state;
  assert.equal(state.cpu.get(1), 50); // zero is a valid baseline
  assert.equal(state.cpu.get(2), 10);
  for (const pid of [3, 4, 5, 6]) assert.equal(state.cpu.has(pid), false);
  assert.equal(h.elements.get("pfCpu").textContent, "0.6 cores");
  state.sort = "cpu";
  h.ui.render();
  assert.deepEqual(h.rendered().map(row => row.dataset.pid), [1, 2, 3, 4, 5, 6]);
  assert.match(h.rendered()[0].innerHTML, /<em>50%<\/em>/);
  assert.match(h.rendered()[2].innerHTML, /<em>—<\/em>/);
  h.ui.render();
  assert.equal(state.cpu.get(1), 50); // rerender does not recompute against now
  assert.match(h.rendered()[0].innerHTML, /<em>50%<\/em>/);
});

test("too-fast samples retain baseline; recovered access needs two valid samples", async () => {
  const h = harness();
  await h.sample(0, [proc(1, 0, "a"), proc(2, 0, null)]);
  await h.sample(20, [proc(1, 10, "a"), proc(2, 1, "b")]);
  assert.equal(h.ui.state.cpu.size, 0);
  await h.sample(1000, [proc(1, 250, "a"), proc(2, 100, "b")]);
  assert.equal(h.ui.state.cpu.get(1), 25);
  assert.equal(h.ui.state.cpu.has(2), false);
  await h.sample(2000, [proc(1, 1750, "a"), proc(2, 100, "b")]);
  assert.equal(h.ui.state.cpu.get(1), 150); // multi-core work is not truncated
  assert.equal(h.ui.state.cpu.get(2), 0);
});
