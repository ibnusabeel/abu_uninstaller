/* changelog lightbox: one dialog, deep-linkable, keyboard friendly. */
(function () {
  "use strict";

  var dlg = document.getElementById("changelogDialog");
  if (!dlg || typeof dlg.showModal !== "function") return; // no dialog support: the list stays inline

  var panel = dlg.querySelector(".cl-panel");
  var body = document.getElementById("clBody");
  var list = document.querySelector("#changelog .changelog");
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var lastFocus = null;
  var openedBy = null;

  /* Move the authored list into the dialog. It is written inline so the page
     still reads with JS off; main.js reveals .will nodes, so strip the class
     before it runs or the entries would stay transparent inside the dialog. */
  if (body && list) {
    Array.prototype.forEach.call(list.querySelectorAll(".will"), function (el) {
      el.classList.remove("will");
      el.style.opacity = "1";
      el.style.transform = "none";
    });
    body.appendChild(list);
  }

  var entries = dlg.querySelectorAll(".cl-entry");
  var latest = document.getElementById("clLatest");
  var releases = document.getElementById("clReleases");
  var count = document.getElementById("clCount");
  if (entries.length) {
    if (releases) releases.textContent = entries.length + " releases";
    if (count) count.textContent = String(entries.length);
    var head = entries[0].querySelector(".cl-head h3");
    if (latest && head) latest.textContent = "ล่าสุด " + head.textContent.trim();
  }

  function baseUrl() { return location.pathname + location.search; }

  function syncHash(on, replace) {
    if (!history.pushState) return;
    if (on) {
      if (location.hash === "#changelog") return;
      history[replace ? "replaceState" : "pushState"]({ changelog: 1 }, "", baseUrl() + "#changelog");
    } else if (location.hash === "#changelog") {
      history.replaceState(null, "", baseUrl());
    }
  }

  function open(opts) {
    if (dlg.open) return;
    opts = opts || {};
    lastFocus = document.activeElement;
    syncHash(true, opts.replaceHash === true);
    dlg.showModal();
    document.documentElement.classList.add("cl-open");
    document.body.style.overflow = "hidden";
    if (body) body.scrollTop = 0;
    if (!reduce && window.gsap && panel) {
      gsap.killTweensOf([panel, body]);
      gsap.fromTo(panel,
        { opacity: 0, y: 16, scale: 0.986 },
        { opacity: 1, y: 0, scale: 1, duration: 0.34, ease: "power3.out", clearProps: "transform" });
      if (body) gsap.fromTo(body, { opacity: 0 }, { opacity: 1, duration: 0.42, delay: 0.05 });
    }
    var closeBtn = dlg.querySelector(".cl-x");
    if (closeBtn) closeBtn.focus();
  }

  function close() {
    if (dlg.open) dlg.close();
  }

  dlg.addEventListener("close", function () {
    document.documentElement.classList.remove("cl-open");
    document.body.style.overflow = "";
    if (!reduce && window.gsap) gsap.set(panel, { clearProps: "all" });
    var back = openedBy || (lastFocus && lastFocus !== document.body ? lastFocus : null);
    if (back && back.focus && document.contains(back)) back.focus();
    openedBy = null;
    lastFocus = null;
    syncHash(false);
  });

  /* keep Tab inside the dialog: Chromium lets focus fall to <body> between cycles */
  dlg.addEventListener("keydown", function (e) {
    if (e.key !== "Tab") return;
    var f = dlg.querySelectorAll("button, a[href], [tabindex=\"0\"]");
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  /* backdrop click: only the dialog element itself is the backdrop area */
  dlg.addEventListener("click", function (e) { if (e.target === dlg) close(); });

  document.addEventListener("click", function (e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var opener = t.closest("[data-changelog-open]");
    if (opener) {
      e.preventDefault();
      openedBy = opener;
      open();
      return;
    }
    if (t.closest("[data-changelog-close]")) {
      e.preventDefault();
      close();
    }
  });

  document.addEventListener("keydown", function (e) {
    if (e.key !== "c" && e.key !== "C") return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    if (dlg.open) return;
    var a = document.activeElement;
    if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
    e.preventDefault();
    open();
  });

  window.addEventListener("popstate", function () {
    if (location.hash === "#changelog") open({ replaceHash: true });
    else close();
  });

  if (location.hash === "#changelog") open({ replaceHash: true });
})();