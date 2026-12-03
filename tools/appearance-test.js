"use strict";
const assert = require("assert");
const fs = require("fs");
const vm = require("vm");
const source = fs.readFileSync(require("path").join(__dirname, "../ui/appearance.js"), "utf8");
function setup(initial = {}, blocked = false) {
  const store = { ...initial };
  const elements = {};
  for (const id of ["themeSelect", "fontSelect"]) elements[id] = { value: "", addEventListener(type, fn) { this[type] = fn; } };
  const root = { dataset: {}, style: { setProperty(k, v) { this[k] = v; } } };
  const localStorage = { getItem(k) { if (blocked) throw Error("blocked"); return store[k] ?? null; }, setItem(k, v) { if (blocked) throw Error("blocked"); store[k] = v; } };
  vm.runInNewContext(source, { document: { getElementById: id => elements[id], documentElement: root }, localStorage });
  return { elements, root, store };
}
let a = setup();
assert.equal(a.root.dataset.theme, "dark"); assert.equal(a.root.style["--font-scale"], "1.2");
a.elements.themeSelect.value = "light"; a.elements.themeSelect.change();
a.elements.fontSelect.value = "1.4"; a.elements.fontSelect.change();
assert.equal(a.root.dataset.theme, "light"); assert.equal(a.root.style["--font-scale"], "1.4");
a = setup(a.store); assert.equal(a.elements.themeSelect.value, "light"); assert.equal(a.elements.fontSelect.value, "1.4");
a = setup({ "abu.theme": "bad", "abu.fontScale": "99" }); assert.equal(a.root.dataset.theme, "dark"); assert.equal(a.root.style["--font-scale"], "1.2");
a = setup({ "abu.fontScale": "1" }); assert.equal(a.root.style["--font-scale"], "1");
a = setup({}, true); a.elements.themeSelect.value = "light"; a.elements.themeSelect.change(); assert.equal(a.root.dataset.theme, "light");
console.log("appearance settings: defaults, changes, persistence, invalid and blocked storage passed");
