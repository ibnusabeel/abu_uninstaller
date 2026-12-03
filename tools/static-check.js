
"use strict";
const fs = require("fs");
const ROOT = "C:\\Users\\ibnus\\code\\uninstaller";
const html = fs.readFileSync(ROOT + "\\ui\\index.html", "utf8");
const procs = fs.readFileSync(ROOT + "\\ui\\procs.js", "utf8");
const app = fs.readFileSync(ROOT + "\\ui\\app.js", "utf8");
const css = fs.readFileSync(ROOT + "\\ui\\app.css", "utf8");
const main = fs.readFileSync(ROOT + "\\src\\main.rs", "utf8");
const ids = new Set(Array.from(html.matchAll(/id="([^"]+)"/g)).map(m => m[1]));
const classes = new Set(Array.from(html.matchAll(/class="([^"]+)"/g)).flatMap(m => m[1].split(/\s+/)));
const missing = [];
const refIds = new Set(Array.from(procs.matchAll(/\$\("([A-Za-z0-9_-]+)"\)/g)).map(m => m[1]));
for (const id of refIds) if (!ids.has(id)) missing.push("missing id: #" + id);
const handlers = new Set(Array.from(main.matchAll(/^\s{8}([a-z_0-9]+),?\s*$/gm)).map(m => m[1]));
const invoked = new Set([...Array.from(procs.matchAll(/invoke\("([a-z_0-9]+)"/g)).map(m => m[1]),
                         ...Array.from(app.matchAll(/invoke\("([a-z_0-9]+)"/g)).map(m => m[1])]);
const noHandler = [...invoked].filter(c => !main.includes(c + ",") && !main.includes(c + "\n") && !new RegExp("\\b" + c + "\\b").test(main));
const cssSels = Array.from(css.matchAll(/\.(p[a-z-]+|pt-[a-z]+|proc-[a-z-]+|tab[a-z-]*)/g)).map(m => m[1]);
const uniq = [...new Set(cssSels)];
console.log("ids in html      : " + ids.size);
console.log("ids used by procs: " + refIds.size);
console.log("MISSING IDS      : " + (missing.length ? missing.join(", ") : "none"));
console.log("invoke targets   : " + [...invoked].join(", "));
console.log("NO RUST HANDLER  : " + (noHandler.length ? noHandler.join(", ") : "none"));
console.log("proc css selectors: " + uniq.length + " -> " + uniq.slice(0, 40).join(" "));
console.log("script tags      : " + (html.match(/<script src="[^"]+"/g) || []).join(" "));
console.log("tabs present     : " + (html.includes('data-tab="apps"') && html.includes('data-tab="procs"')));
console.log("procs.js bytes   : " + procs.length + ", css bytes: " + css.length);