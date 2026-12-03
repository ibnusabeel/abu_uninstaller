
"use strict";
// Headless verification of ui/install.html (setup window) against a DOM stub.
const fs = require("fs");
const vm = require("vm");
const ROOT = "C:\\Users\\ibnus\\code\\uninstaller";

let pass = 0, fail = 0;
function ck(name, cond, extra) {
  if (cond) { pass++; console.log("  ok   " + name); }
  else { fail++; console.log("  FAIL " + name + (extra ? "  << " + extra : "")); }
}

class Cls {
  constructor() { this.s = new Set(); }
  add() { for (const c of arguments) this.s.add(c); }
  remove() { for (const c of arguments) this.s.delete(c); }
  toggle(c, on) { if (on === undefined) { this.s.has(c) ? this.s.delete(c) : this.s.add(c); } else if (on) this.s.add(c); else this.s.delete(c); }
  contains(c) { return this.s.has(c); }
}
class El {
  constructor(id, tag) {
    this.id = id || ""; this.tag = tag || "div";
    this.classList = new Cls(); this.children = []; this.parent = null;
    this.dataset = {}; this.style = {}; this.listeners = {};
    this._text = ""; this._html = ""; this.title = ""; this.disabled = false;
    this.scrollTop = 0; this.onclick = null;
  }
  get className() { return Array.from(this.classList.s).join(" "); }
  set className(v) { this.classList.s = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get textContent() { return this._text; }
  set textContent(v) { this._text = String(v); this.children = []; }
  get innerHTML() { return this._html; }
  set innerHTML(v) { this._html = String(v); this.children = []; }
  appendChild(c) { c.parent = this; this.children.push(c); return c; }
  addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
  getAttribute(n) {
    if (n.indexOf("data-") === 0) { const v = this.dataset[n.slice(5)]; return v === undefined ? null : v; }
    return this[n] === undefined ? null : String(this[n]);
  }
  fire(t, ev) { (this.listeners[t] || []).forEach((f) => f(Object.assign({ target: this, preventDefault() {}, stopPropagation() {} }, ev || {}))); }
  querySelectorAll(sel) {
    const cls = sel.replace(/^\./, "");
    const out = [];
    const walk = (n) => { n.children.forEach((c) => { if (c.classList.contains(cls)) out.push(c); walk(c); }); };
    walk(this);
    return out;
  }
}
function allText(el) {
  let s = el._text + " " + el._html;
  el.children.forEach((c) => { s += " " + allText(c); });
  return s;
}

const IDS = ["ver","elev","elevTxt","xBtn","kicker","headline","sub","scopes","dMachine","dUser",
  "foot","plan","logTitle","logCount","log","idle","hint","hintPath","cancelBtn","goBtn"];

function makeDom() {
  const ids = new Map();
  IDS.forEach((i) => ids.set(i, new El(i)));
  // Seed the static markup so assertions see what the browser would show
  // before any script runs (the stub does not parse HTML itself).
  const src = fs.readFileSync(ROOT + "\\ui\\install.html", "utf8");
  IDS.forEach((id) => {
    const re = new RegExp("<([a-z0-9]+)([^>]*\\bid=\"" + id + "\"[^>]*)>([\\s\\S]*?)</\\1>", "i");
    const m = re.exec(src);
    if (m) ids.get(id).innerHTML = m[3];
  });
  const scopes = ["machine", "user"].map((s) => {
    const b = new El("", "button"); b.className = "scope"; b.dataset.scope = s; return b;
  });
  const doc = {
    activeElement: null,
    getElementById: (i) => ids.get(i) || (ids.set(i, new El(i)), ids.get(i)),
    createElement: (t) => new El("", t),
    querySelector: (sel) => {
      const m = /\.scope\[data-scope="([^"]+)"\]/.exec(sel);
      return m ? scopes.find((b) => b.dataset.scope === m[1]) || null : null;
    },
    querySelectorAll: (sel) => (sel === ".scope" ? scopes : []),
    addEventListener: (t, f) => { (doc._l[t] = doc._l[t] || []).push(f); },
    _l: {},
    dispatch: (t, ev) => (doc._l[t] || []).forEach((f) => f(Object.assign({ preventDefault() {}, stopPropagation() {} }, ev || {}))),
  };
  return { doc, ids, scopes };
}

function loadHtml() {
  const src = fs.readFileSync(ROOT + "\\ui\\install.html", "utf8");
  const m = /<script>([\s\S]*?)<\/script>/.exec(src);
  return { src, script: m[1] };
}

const PLAN = {
  mode: "install", appName: "Abu Uninstaller", version: "2.0.0", scope: "user", scopeLabel: "THIS USER",
  installDir: "C:\\Users\\x\\AppData\\Local\\Programs\\Abu Uninstaller",
  exePath: "C:\\Users\\x\\AppData\\Local\\Programs\\Abu Uninstaller\\AbuUninstaller.exe",
  sourceExe: "C:\\setup\\AbuUninstaller-Setup.exe", installed: false, installedScope: null,
  elevated: false, shortcuts: ["C:\\sm\\Abu Uninstaller.lnk", "C:\\dt\\Abu Uninstaller.lnk"],
  registryKey: "HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\AbuUninstaller",
  sizeBytes: 3533312, freeBytes: 512 * 1024 * 1024 * 1024, user: "operator", host: "HOST",
};
const PLAN_MACHINE = Object.assign({}, PLAN, { scope: "machine", scopeLabel: "ALL USERS", elevated: true,
  installDir: "C:\\Program Files\\Abu Uninstaller" });

const OK_STEPS = [
  { label: "CREATE INSTALL DIRECTORY", status: "ok", detail: "C:\\Program Files\\Abu Uninstaller" },
  { label: "COPY BINARY", status: "ok", detail: "3533312 bytes" },
  { label: "START MENU SHORTCUT", status: "ok", detail: "C:\\sm\\Abu Uninstaller.lnk" },
  { label: "DESKTOP SHORTCUT", status: "ok", detail: "C:\\dt\\Abu Uninstaller.lnk" },
  { label: "APPS & FEATURES ENTRY", status: "ok", detail: "HKLM\\...\\AbuUninstaller" },
  { label: "VERIFY INSTALLATION", status: "ok", detail: "binary=true registry=true" },
];
const BAD_STEPS = [
  { label: "CREATE INSTALL DIRECTORY", status: "ok", detail: "ok" },
  { label: "APPS & FEATURES ENTRY", status: "fail", detail: "create HKLM\\...: Access is denied. (os error 5)" },
  { label: "VERIFY INSTALLATION", status: "fail", detail: "binary=true registry=false" },
];

function boot(opts) {
  const dom = makeDom();
  const calls = [];
  const responses = opts.responses || {};
  const win = {
    __TAURI__: {
      core: {
        invoke: (cmd, args) => {
          calls.push({ cmd, args });
          if (responses[cmd]) return Promise.resolve(typeof responses[cmd] === "function" ? responses[cmd](args) : responses[cmd]);
          return Promise.resolve(null);
        },
      },
    },
  };
  const ctx = vm.createContext({ window: win, document: dom.doc, console, setTimeout, clearTimeout, Promise, Date, String, Array, Math, JSON, Object, Error, parseInt, parseFloat });
  const { script } = loadHtml();
  vm.runInContext(script, ctx, { filename: "install.html<script>" });
  return { dom, calls, ctx };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  console.log("== install.html / boot (install mode) ==");
  {
    const b = boot({ responses: { app_mode: "install", install_plan: PLAN } });
    await wait(40);
    const ids = b.dom.ids;
    ck("app_mode invoked", b.calls.some((c) => c.cmd === "app_mode"));
    ck("install_plan invoked", b.calls.some((c) => c.cmd === "install_plan"));
    ck("plan requested with scope auto", (b.calls.find((c) => c.cmd === "install_plan") || {}).args.scope === "auto");
    ck("goBtn label INSTALL", ids.get("goBtn").textContent === "INSTALL", ids.get("goBtn").textContent);
    ck("headline mentions INSTALL", /INSTALL/.test(ids.get("headline").innerHTML));
    ck("plan grid has 7 cells", ids.get("plan").children.length === 7, String(ids.get("plan").children.length));
    const planTxt = allText(ids.get("plan"));
    ck("plan shows scope label", planTxt.indexOf("THIS USER") >= 0);
    ck("plan shows disk free", /GB/.test(planTxt));
    ck("plan shows NOT INSTALLED", planTxt.indexOf("NOT INSTALLED") >= 0);
    ck("hintPath = install dir", ids.get("hintPath").textContent === PLAN.installDir, ids.get("hintPath").textContent);
    ck("elev badge USER", ids.get("elevTxt").textContent === "USER");
    ck("elev badge not .on", !ids.get("elev").classList.contains("on"));
    ck("user scope selected", b.dom.scopes[1].classList.contains("sel") && !b.dom.scopes[0].classList.contains("sel"));
    ck("idle text visible", /INSTALL/.test(ids.get("idle").innerHTML));
  }

  console.log("== scope switch to ALL USERS ==");
  {
    const b = boot({ responses: { app_mode: "install", install_plan: (a) => (a.scope === "machine" ? PLAN_MACHINE : PLAN) } });
    await wait(40);
    b.dom.scopes[0].fire("click");
    await wait(40);
    const calls = b.calls.filter((c) => c.cmd === "install_plan");
    ck("second plan call uses machine", calls.length === 2 && calls[1].args.scope === "machine", JSON.stringify(calls.map((c) => c.args)));
    const ids = b.dom.ids;
    ck("machine scope marked selected", b.dom.scopes[0].classList.contains("sel"));
    ck("elev badge ADMIN", ids.get("elevTxt").textContent === "ADMIN");
    ck("elev badge .on", ids.get("elev").classList.contains("on"));
    ck("plan shows ALL USERS", allText(ids.get("plan")).indexOf("ALL USERS") >= 0);
    ck("target path is Program Files", ids.get("hintPath").textContent.indexOf("Program Files") >= 0);
  }

  console.log("== successful install run ==");
  {
    const b = boot({ responses: { app_mode: "install", install_plan: PLAN, install_run: { ok: true, mode: "install", scope: "user", exePath: PLAN.exePath, steps: OK_STEPS, error: null } } });
    await wait(40);
    const ids = b.dom.ids;
    ids.get("goBtn").fire("click");
    await wait(1200);
    ck("install_run invoked", b.calls.some((c) => c.cmd === "install_run"));
    const rows = ids.get("log").querySelectorAll(".row");
    ck("log has 6 steps + DONE", rows.length === 7, String(rows.length));
    ck("first row is ok", rows[0].classList.contains("ok"));
    ck("last row is DONE", /DONE/.test(allText(rows[rows.length - 1])));
    ck("logCount updated", /STEP/.test(ids.get("logCount").textContent), ids.get("logCount").textContent);
    ck("button becomes LAUNCH", ids.get("goBtn").textContent === "LAUNCH", ids.get("goBtn").textContent);
    ck("button has .done", ids.get("goBtn").classList.contains("done"));
    ck("headline READY TO USE", /READY TO/.test(ids.get("headline").innerHTML));
    ck("scope cards hidden", ids.get("scopes").classList.contains("hidden"));
    ck("hint mentions Start Menu", /Start Menu/.test(ids.get("hint").innerHTML));
    ck("button enabled again", ids.get("goBtn").disabled === false);
    ids.get("goBtn").onclick();
    await wait(60);
    ck("launch invoked", b.calls.some((c) => c.cmd === "install_launch"));
    ck("close invoked after launch", b.calls.some((c) => c.cmd === "install_close"));
  }

  console.log("== failed install (access denied) ==");
  {
    const b = boot({ responses: { app_mode: "install", install_plan: PLAN_MACHINE, install_run: { ok: false, mode: "install", scope: "machine", exePath: "x", steps: BAD_STEPS, error: BAD_STEPS[1].detail } } });
    await wait(40);
    const ids = b.dom.ids;
    ids.get("goBtn").fire("click");
    await wait(900);
    ck("error row rendered", ids.get("log").querySelectorAll(".row").length >= 4);
    ck("headline FAILED", /FAILED/.test(ids.get("headline").innerHTML));
    ck("hint names administrator", /[Aa]dministrator/.test(ids.get("hint").innerHTML));
    ck("button says RETRY", ids.get("goBtn").textContent === "RETRY", ids.get("goBtn").textContent);
    ck("button re-enabled", ids.get("goBtn").disabled === false);
    ck("scopes still visible", !ids.get("scopes").classList.contains("hidden"));
  }

  console.log("== uninstall mode ==");
  {
    const b = boot({ responses: { app_mode: "uninstall", install_plan: Object.assign({}, PLAN, { installed: true, scope: "user" }), install_run: { ok: true, mode: "uninstall", scope: "user", exePath: "x", steps: [
      { label: "REMOVE START MENU SHORTCUT", status: "ok", detail: "gone" },
      { label: "REMOVE DESKTOP SHORTCUT", status: "ok", detail: "gone" },
      { label: "REMOVE APPS & FEATURES ENTRY", status: "skip", detail: "not registered" },
      { label: "REMOVE INSTALL DIRECTORY", status: "ok", detail: "queued" },
    ], error: null } } });
    await wait(40);
    const ids = b.dom.ids;
    ck("goBtn label REMOVE", ids.get("goBtn").textContent === "REMOVE", ids.get("goBtn").textContent);
    ck("button styled danger", ids.get("goBtn").classList.contains("danger"));
    ck("headline UNINSTALL", /UNINSTALL/.test(ids.get("headline").innerHTML));
    ck("scope cards hidden in uninstall", ids.get("scopes").classList.contains("hidden"));
    ck("cancel says CANCEL", ids.get("cancelBtn").textContent === "CANCEL");
    ck("idle mentions REMOVE", /REMOVE/.test(ids.get("idle").innerHTML));
    ids.get("goBtn").fire("click");
    await wait(900);
    ck("removal logged", ids.get("log").querySelectorAll(".row").length === 5, String(ids.get("log").querySelectorAll(".row").length));
    ck("skip row styled skip", ids.get("log").querySelectorAll(".row")[2].classList.contains("skip"));
    ck("headline UNINSTALL COMPLETE", /COMPLETE/.test(ids.get("headline").innerHTML));
    ck("button becomes CLOSE", ids.get("goBtn").textContent === "CLOSE", ids.get("goBtn").textContent);
  }

  console.log("== keyboard ==");
  {
    const b = boot({ responses: { app_mode: "install", install_plan: PLAN, install_run: { ok: true, mode: "install", scope: "user", exePath: "x", steps: OK_STEPS, error: null } } });
    await wait(40);
    b.dom.doc.dispatch("keydown", { key: "Escape" });
    await wait(30);
    ck("Escape closes", b.calls.some((c) => c.cmd === "install_close"));
    b.dom.doc.dispatch("keydown", { key: "Enter" });
    await wait(1100);
    ck("Enter starts install", b.calls.some((c) => c.cmd === "install_run"));
  }

  console.log("");
  console.log("TOTAL " + (pass + fail) + " checks, FAILURES " + fail);
  process.exit(fail ? 1 : 0);
})();
