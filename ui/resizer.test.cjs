"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");

test("resizer clamps width, persists to localStorage, and attaches drag/dblclick handles", () => {
  const store = new Map([["abu.railWidth", "410"]]);
  const rootStyle = {
    props: {},
    setProperty(k, v) { this.props[k] = v; },
    getPropertyValue(k) { return this.props[k] || ""; },
  };
  let appendedHandle = null;
  const rail = {
    querySelector() { return null; },
    appendChild(el) { appendedHandle = el; },
    getBoundingClientRect() { return { width: 410 }; },
  };
  const winListeners = {};
  const document = {
    documentElement: { style: rootStyle },
    body: { classList: { add() {}, remove() {} } },
    querySelectorAll(sel) { return sel === ".shell > .rail" ? [rail] : []; },
    createElement() {
      const l = {};
      return {
        className: "",
        title: "",
        listeners: l,
        classList: { add() {}, remove() {} },
        setAttribute() {},
        addEventListener(ev, fn) { l[ev] = fn; },
      };
    },
  };
  const window = {
    innerWidth: 1320,
    addEventListener(ev, fn) { winListeners[ev] = fn; },
    removeEventListener(ev) { delete winListeners[ev]; },
  };
  const localStorage = {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
  };

  vm.runInNewContext(readFileSync(join(__dirname, "resizer.js"), "utf8"), {
    window, document, localStorage, Math, Number, String, parseFloat,
  });

  // Saved width applied immediately at boot
  assert.equal(rootStyle.props["--rail-w"], "410px");

  winListeners.DOMContentLoaded();
  assert.ok(appendedHandle, "expected .rail-resizer handle appended");

  // Dragging beyond max clamps cleanly
  appendedHandle.listeners.mousedown({ button: 0, clientX: 410, preventDefault() {} });
  winListeners.mousemove({ clientX: 1200 });
  winListeners.mouseup({ clientX: 1200 });
  assert.equal(rootStyle.props["--rail-w"], "620px");
  assert.equal(store.get("abu.railWidth"), "620");

  // Double-click resets to 340px
  appendedHandle.listeners.dblclick({ preventDefault() {} });
  assert.equal(rootStyle.props["--rail-w"], "340px");
  assert.equal(store.get("abu.railWidth"), "340");
});
