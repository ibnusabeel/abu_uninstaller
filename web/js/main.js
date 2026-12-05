/* Abu Uninstaller · landing page behaviour
   GSAP + ScrollTrigger orchestration. Everything degrades to readable HTML. */
(function () {
  "use strict";

  var doc = document.documentElement;
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var fine = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  var hasGsap = typeof window.gsap !== "undefined";
  var hasST = hasGsap && typeof window.ScrollTrigger !== "undefined";

  /* If either library failed to load, unhide every reveal target immediately. */
  if (!hasGsap || !hasST) doc.classList.add("no-anim");

  if (hasST) {
    gsap.registerPlugin(ScrollTrigger);
    if (window.DrawSVGPlugin) gsap.registerPlugin(window.DrawSVGPlugin);
    ScrollTrigger.config({ ignoreMobileResize: true });
  }

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function clamp(n, a, b) { return Math.min(b, Math.max(a, n)); }
  function pad(n) { return String(n).length < 2 ? "0" + n : String(n); }
  function fmt(n) { return Math.round(n).toLocaleString("en-US"); }

  /* ---------------------------------------------------------------
     boot counter
  --------------------------------------------------------------- */
  var boot = $("#boot");
  var bootPct = $("#bootPct");
  var introPlayed = false;

  function playIntro() {
    if (introPlayed) return;
    introPlayed = true;
    if (!hasGsap || reduce) return;
    /* The hidden state comes from CSS (translateY(112%)), which GSAP parses as
       a pixel offset on y. Animating yPercent alone would leave that offset in
       place and the headline would never appear, so pin both axes explicitly. */
    gsap.timeline({ defaults: { ease: "expo.out" } })
      .fromTo(".hero-line-in", { yPercent: 112, y: 0 }, { yPercent: 0, duration: 1.15, stagger: 0.1 }, 0)
      .fromTo(".hero-fade", { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.9, stagger: 0.085 }, 0.5);
  }

  function bootDone() {
    playIntro();
    if (boot) {
      window.setTimeout(function () {
        if (boot && boot.parentNode) boot.parentNode.removeChild(boot);
      }, 700);
    }
  }

  if (boot) {
    if (hasGsap && !reduce) {
      var bObj = { v: 0 };
      gsap.to(bObj, {
        v: 100, duration: 1.45, ease: "power1.inOut",
        onUpdate: function () { if (bootPct) bootPct.textContent = pad(Math.round(bObj.v)); },
        onComplete: function () {
          if (bootPct) bootPct.textContent = "100";
          window.setTimeout(function () {
            boot.classList.add("is-done");
            bootDone();
          }, 120);
        }
      });
      /* failsafe: never let the overlay trap the page */
      window.setTimeout(function () {
        if (boot && !boot.classList.contains("is-done")) { boot.classList.add("is-done"); bootDone(); }
      }, 2600);
    } else {
      boot.classList.add("is-done");
      bootDone();
    }
  } else {
    playIntro();
  }

  /* ---------------------------------------------------------------
     nav, progress, mobile panel
  --------------------------------------------------------------- */
  var nav = $("#nav");
  var navLinks = $("#navLinks");
  var burger = $("#navBurger");
  var progressBar = $("#progressBar");
  var navOpen = false;
  var scrollQueued = false;

  function navStuck() {
    if (nav) nav.classList.toggle("is-stuck", window.scrollY > 8);
    if (progressBar) {
      var se = document.scrollingElement || doc;
      var max = se.scrollHeight - window.innerHeight;
      var p = max > 0 ? se.scrollTop / max : 0;
      progressBar.style.transform = "scaleX(" + clamp(p, 0, 1).toFixed(4) + ")";
    }
    scrollQueued = false;
  }

  window.addEventListener("scroll", function () {
    if (scrollQueued) return;
    scrollQueued = true;
    window.requestAnimationFrame(navStuck);
  }, { passive: true });
  navStuck();

  function setNav(open) {
    if (!navLinks || !burger) return;
    navOpen = open;
    navLinks.classList.toggle("is-open", open);
    burger.setAttribute("aria-expanded", open ? "true" : "false");
    burger.setAttribute("aria-label", open ? "ปิดเมนู" : "เปิดเมนู");
    document.body.classList.toggle("nav-open", open);
    if (open) {
      var first = navLinks.querySelector("a");
      if (first) window.setTimeout(function () { first.focus(); }, 60);
    }
  }

  if (burger && navLinks) {
    burger.addEventListener("click", function () { setNav(!navOpen); });
    navLinks.addEventListener("click", function (e) {
      if (e.target && e.target.closest && e.target.closest("a")) setNav(false);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && navOpen) { setNav(false); burger.focus(); }
    });
    window.addEventListener("resize", function () {
      if (navOpen && window.innerWidth > 900) setNav(false);
    });
  }

  /* ---------------------------------------------------------------
     pointer: magnetic buttons + custom cursor
  --------------------------------------------------------------- */
  if (fine && hasGsap && !reduce) {
    $$(".magnetic").forEach(function (el) {
      var xTo = gsap.quickTo(el, "x", { duration: 0.42, ease: "power3" });
      var yTo = gsap.quickTo(el, "y", { duration: 0.42, ease: "power3" });
      el.addEventListener("pointermove", function (e) {
        var r = el.getBoundingClientRect();
        xTo(clamp((e.clientX - r.left - r.width / 2) * 0.18, -8, 8));
        yTo(clamp((e.clientY - r.top - r.height / 2) * 0.3, -6, 6));
      });
      el.addEventListener("pointerleave", function () { xTo(0); yTo(0); });
    });

    var cursor = $("#cursor");
    if (cursor) {
      doc.classList.add("has-cursor");
      var ring = cursor.querySelector(".cursor-ring");
      var dot = cursor.querySelector(".cursor-dot");
      var rx = gsap.quickTo(cursor, "x", { duration: 0.5, ease: "power3" });
      var ry = gsap.quickTo(cursor, "y", { duration: 0.5, ease: "power3" });
      var dx = gsap.quickTo(cursor, "x", { duration: 0.12, ease: "power2" });
      var dy = gsap.quickTo(cursor, "y", { duration: 0.12, ease: "power2" });
      var mx = 0, my = 0, shown = false;
      window.addEventListener("pointermove", function (e) {
        mx = e.clientX; my = e.clientY;
        if (!shown) { shown = true; gsap.set(cursor, { x: mx, y: my }); }
        rx(mx); ry(my); dx(mx); dy(my);
        var hot = !!(e.target && e.target.closest && e.target.closest("a,button,summary,[data-row]"));
        document.body.classList.toggle("cursor-hot", hot);
        if (ring) { ring.style.opacity = hot ? "1" : "0.75"; }
        if (dot) { dot.style.opacity = hot ? "0" : "1"; }
      }, { passive: true });
      document.addEventListener("pointerleave", function () {
        if (shown) { shown = false; gsap.to(cursor, { opacity: 0, duration: 0.2 }); }
      });
      document.addEventListener("pointerenter", function () { gsap.to(cursor, { opacity: 1, duration: 0.2 }); });
    }
  }

  /* ---------------------------------------------------------------
     scroll reveals
  --------------------------------------------------------------- */
  if (hasGsap && hasST && !reduce) {
    $$("[data-reveal]").forEach(function (el) {
      gsap.set(el, { opacity: 0, y: 24 });
      ScrollTrigger.create({
        trigger: el, start: "top 89%", once: true,
        onEnter: function () {
          gsap.to(el, { opacity: 1, y: 0, duration: 0.9, ease: "power3.out", clearProps: "transform" });
        }
      });
    });
  }

  /* ---------------------------------------------------------------
     hero scan (HUD counters + 3D sweep)
  --------------------------------------------------------------- */
  var scanBtn = $("#scanBtn");
  var scanSweep = $("#scanSweep");
  var scanStatus = $("#scanStatus");
  var scanLabel = scanBtn ? scanBtn.querySelector(".scan-copy b") : null;
  var scanHint = scanBtn ? scanBtn.querySelector(".scan-copy small") : null;
  var hudItems = $$(".stage-hud li[data-scan-at]");
  var counters = $$("[data-count]").map(function (el) {
    return { el: el, v: 0, target: Number(el.getAttribute("data-count")) || 0 };
  });
  var scanning = false;
  var scanned = false;
  var pendingScan = false;
  var heroReady = false;

  counters.forEach(function (c) { c.el.textContent = "0"; });

  function paintCount(c) { c.el.textContent = fmt(c.v); }

  function finalCounts() {
    counters.forEach(function (c) { c.v = c.target; paintCount(c); });
    hudItems.forEach(function (li) { li.classList.add("is-hit"); });
    if (scanSweep) scanSweep.style.transform = "scaleX(1)";
  }

  function beginScan() {
    if (scanning) return;
    scanning = true;
    if (scanBtn) {
      scanBtn.classList.add("is-scanning");
      scanBtn.setAttribute("aria-busy", "true");
    }
    if (scanLabel) scanLabel.textContent = "กำลังสแกน…";
    if (scanHint) scanHint.textContent = "SAMPLE DATA";
    if (scanStatus) scanStatus.textContent = "กำลังสแกนตัวอย่าง…";

    counters.forEach(function (c) {
      if (hasGsap) gsap.killTweensOf(c);
      c.v = 0; paintCount(c);
    });
    hudItems.forEach(function (li) { li.classList.remove("is-hit"); });

    if (hasGsap && !reduce) {
      if (scanSweep) {
        gsap.killTweensOf(scanSweep);
        gsap.fromTo(scanSweep, { scaleX: 0 }, { scaleX: 1, duration: 2.05, ease: "power1.inOut" });
      }
      hudItems.forEach(function (li) {
        var at = parseFloat(li.getAttribute("data-scan-at")) || 0;
        var count = li.querySelector("[data-count]");
        var c = counters.filter(function (x) { return x.el === count; })[0];
        if (!c) return;
        var d = 2.05 * at;
        window.setTimeout(function () { li.classList.add("is-hit"); }, 2050 * at);
        gsap.to(c, {
          v: c.target, duration: 0.5, delay: d, ease: "power2.out",
          onUpdate: function () { paintCount(c); },
          onComplete: function () { c.v = c.target; paintCount(c); }
        });
      });
      var traces = hudItems.length ? counters[counters.length - 1] : null;
      if (traces) {
        gsap.to(traces, {
          v: traces.target, duration: 0.5, delay: 2.0, ease: "power2.out",
          onUpdate: function () { paintCount(traces); },
          onComplete: function () { traces.v = traces.target; paintCount(traces); }
        });
      }
    } else {
      finalCounts();
    }

    if (window.AbuHero && typeof window.AbuHero.scan === "function") {
      window.AbuHero.scan();
    } else if (!heroReady) {
      pendingScan = true;
    }

    window.setTimeout(function () {
      scanning = false;
      scanned = true;
      if (scanBtn) {
        scanBtn.classList.remove("is-scanning");
        scanBtn.removeAttribute("aria-busy");
      }
      if (scanLabel) scanLabel.textContent = "สแกนอีกครั้ง";
      if (scanHint) scanHint.textContent = "SAMPLE ONLY";
      if (scanStatus) {
        scanStatus.textContent = "สแกนตัวอย่างเสร็จ พบ 16 รายการ · เป็นข้อมูลตัวอย่าง ไม่ได้ตรวจเครื่องจริง";
      }
    }, reduce ? 60 : 2500);
  }

  function runScan() {
    if (scanning) return;
    if (document.hidden) { pendingScan = true; return; }
    beginScan();
  }

  if (scanBtn) {
    scanBtn.addEventListener("click", function () { runScan(); });
  }
  window.addEventListener("abu:hero-ready", function (e) {
    heroReady = true;
    var state = $(".stage-state");
    if (state && e.detail && e.detail.webgl === false) {
      state.innerHTML = '<i></i> CSS FALLBACK';
    }
    if (pendingScan) { pendingScan = false; runScan(); }
  });

  if (reduce) {
    window.setTimeout(finalCounts, 300);
  } else {
    window.setTimeout(function () {
      if (!scanned && !document.hidden) runScan();
    }, 2900);
  }

  /* ---------------------------------------------------------------
     trace map (targets)
  --------------------------------------------------------------- */
  var traceMap = $(".trace-map");
  var rows = $$(".target-row");
  var nodes = $$(".tnode");

  function setTarget(key) {
    rows.forEach(function (r) { r.classList.toggle("is-active", r.getAttribute("data-row") === key); });
    nodes.forEach(function (n) { n.classList.toggle("is-active", n.getAttribute("data-node") === key); });
  }

  rows.forEach(function (r) {
    var key = r.getAttribute("data-row");
    r.addEventListener("mouseenter", function () { setTarget(key); });
    r.addEventListener("pointerenter", function () { setTarget(key); });
    r.addEventListener("focusin", function () { setTarget(key); });
    r.addEventListener("mouseleave", function () { setTarget(null); });
    r.addEventListener("focusout", function () { setTarget(null); });
  });

  if (traceMap && hasGsap && hasST && !reduce) {
    ScrollTrigger.create({
      trigger: traceMap, start: "top 78%", once: true,
      onEnter: function () {
        var lines = $$(".trace-lines path", traceMap);
        if (window.DrawSVGPlugin) {
          gsap.from(lines, { drawSVG: "0%", duration: 1.15, stagger: 0.07, ease: "power2.inOut" });
        } else {
          gsap.from(lines, { opacity: 0, duration: 0.8, stagger: 0.06 });
        }
        gsap.from(nodes, {
          scale: 0.2, opacity: 0, transformOrigin: "50% 50%",
          duration: 0.65, stagger: 0.06, ease: "back.out(1.7)", delay: 0.35
        });
      }
    });
  }

  /* ---------------------------------------------------------------
     how: step-driven screenshot viewer
  --------------------------------------------------------------- */
  var steps = $$(".how-step");
  var shots = $$(".app-screen .shot");
  var appCaption = $("#appCaption");
  var howCaption = $("#howCaption");
  var howCaptionTag = $(".how-caption span");
  var stepMeta = [
    { tag: "LIST / SELECT TARGET", cap: "เริ่มจากรายการที่ติดตั้งอยู่ หรือไฟล์ .exe ที่ถอนไม่สมบูรณ์" },
    { tag: "SCAN / TRACE REVIEW", cap: "ตรวจทุกอย่างที่จะถูกลบ ทั้งไฟล์ รีจิสทรี บริการ และงานตั้งเวลา" },
    { tag: "PURGE / 3-PASS OVERWRITE", cap: "ยืนยันแล้วจึงลบ และเขียนทับ 3 รอบก่อนคืนพื้นที่" }
  ];

  function setStep(i) {
    i = clamp(i, 0, steps.length - 1);
    steps.forEach(function (s, n) { s.classList.toggle("is-active", n === i); });
    shots.forEach(function (s, n) { s.classList.toggle("is-on", n === i); });
    var meta = stepMeta[i] || stepMeta[0];
    if (appCaption) appCaption.textContent = meta.tag;
    if (howCaption) howCaption.textContent = meta.cap;
    if (howCaptionTag) howCaptionTag.textContent = "STEP " + (i + 1);
  }

  if (steps.length) {
    var howSection = $(".how") || steps[0];
    var activeStep = 0;
    setStep(0);

    function syncStep() {
      var mid = window.innerHeight * 0.54;
      var best = 0, bestD = Infinity;
      steps.forEach(function (s, i) {
        var r = s.getBoundingClientRect();
        var d = Math.abs(r.top + r.height / 2 - mid);
        if (d < bestD) { bestD = d; best = i; }
      });
      if (best !== activeStep) { activeStep = best; setStep(best); }
    }

    if (hasST && !reduce) {
      ScrollTrigger.create({
        trigger: howSection, start: "top 82%", end: "bottom 18%",
        onUpdate: syncStep,
        onEnter: syncStep,
        onEnterBack: syncStep,
        onLeaveBack: function () { activeStep = 0; setStep(0); },
        onLeave: function () { activeStep = steps.length - 1; setStep(steps.length - 1); }
      });
    }
  }

  /* ---------------------------------------------------------------
     tools: pinned horizontal track / native scroll on small screens
  --------------------------------------------------------------- */
  var toolsPin = $("#toolsPin");
  var toolsTrack = $("#toolsTrack");
  var toolsBar = $("#toolsBar");
  var toolsIndex = $("#toolsIndex");
  var toolPanels = toolsTrack ? $$(".tool-panel[data-tool]", toolsTrack) : [];
  var toolSlides = toolsTrack ? $$(".tool-panel", toolsTrack) : [];
  var toolsST = null;

  function toolsNative() { return toolsPin && toolsPin.classList.contains("is-native"); }

  function toolsMaxX() {
    if (!toolsTrack) return 0;
    var vw = toolsPin && toolsPin.clientWidth ? toolsPin.clientWidth : document.documentElement.clientWidth;
    return Math.max(0, toolsTrack.scrollWidth - vw);
  }

  function toolsActive(p) {
    if (!toolSlides.length) return;
    if (typeof p !== "number") p = toolsNative() ? toolsScrollProgress() : 0;
    p = clamp(p, 0, 1);
    var best = Math.round(p * (toolSlides.length - 1));
    toolSlides.forEach(function (panel, i) { panel.classList.toggle("is-active", i === best); });
    if (toolsIndex) toolsIndex.textContent = pad(Math.min(best + 1, toolPanels.length));
  }

  function toolsScrollProgress() {
    if (!toolsTrack || !toolsBar) return 0;
    var max = toolsTrack.scrollWidth - toolsTrack.clientWidth;
    var p = max > 0 ? toolsTrack.scrollLeft / max : 0;
    toolsBar.style.transform = "scaleX(" + (0.08 + clamp(p, 0, 1) * 0.92).toFixed(4) + ")";
    return p;
  }

  if (toolsTrack) {
    toolsTrack.addEventListener("scroll", function () {
      if (!toolsNative()) return;
      toolsActive(toolsScrollProgress());
    }, { passive: true });
  }

  function toolsGo(dir) {
    if (!toolsTrack || !toolPanels.length) return;
    var last = Math.max(0, toolSlides.length - 1);
    if (toolsNative()) {
      var max = Math.max(0, toolsTrack.scrollWidth - toolsTrack.clientWidth);
      var idx = Math.round((max > 0 ? clamp(toolsTrack.scrollLeft / max, 0, 1) : 0) * last);
      var i = clamp(idx + dir, 0, last);
      var left = last > 0 ? (i / last) * max : 0;
      toolsTrack.scrollTo({ left: left, behavior: reduce ? "auto" : "smooth" });
      return;
    }
    if (!toolsST) return;
    var idx = Math.round(clamp(toolsST.progress, 0, 1) * last);
    var i = clamp(idx + dir, 0, last);
    var p = last > 0 ? i / last : 0;
    var top = toolsST.start + p * (toolsST.end - toolsST.start);
    window.scrollTo({ top: top + 2, behavior: reduce ? "auto" : "smooth" });
  }

  var toolPrev = $("#toolPrev");
  var toolNext = $("#toolNext");
  if (toolPrev) toolPrev.addEventListener("click", function () { toolsGo(-1); });
  if (toolNext) toolNext.addEventListener("click", function () { toolsGo(1); });

  if (toolsPin && toolsTrack) {
    if (!hasGsap || !hasST || reduce) {
      toolsPin.classList.add("is-native");
    } else {
      var toolsMM = gsap.matchMedia();
      toolsMM.add("(min-width: 981px)", function () {
        var maxX = toolsMaxX();
        if (maxX < 80) {
          toolsPin.classList.add("is-native");
          return function () { toolsPin.classList.remove("is-native"); };
        }
        toolsPin.classList.remove("is-native");
        toolsPin.classList.add("is-pinned");
        var tl = gsap.timeline({
          scrollTrigger: {
            trigger: toolsPin,
            start: "top top",
            end: function () { return "+=" + (toolsMaxX() + window.innerHeight * 0.55); },
            pin: true,
            scrub: 0.65,
            anticipatePin: 1,
            invalidateOnRefresh: true,
            onUpdate: function (self) {
              toolsScrollBar(self.progress);
              toolsActive(self.progress);
            }
          }
        });
        tl.to(toolsTrack, { x: function () { return -toolsMaxX(); }, ease: "none" }, 0);
        if (toolsBar) tl.to(toolsBar, { scaleX: 1, ease: "none" }, 0);
        toolsST = tl.scrollTrigger;
        toolsActive(0);
        return function () {
          toolsPin.classList.remove("is-pinned");
          toolsPin.classList.add("is-native");
          toolsST = null;
          gsap.set(toolsTrack, { clearProps: "transform" });
          if (toolsBar) gsap.set(toolsBar, { clearProps: "transform" });
          toolsActive(toolsScrollProgress());
        };
      });
      toolsMM.add("(max-width: 980px)", function () {
        toolsPin.classList.add("is-native");
        return function () { toolsPin.classList.remove("is-native"); };
      });
      function toolsScrollBar(p) {
        if (toolsBar) toolsBar.style.transform = "scaleX(" + (0.08 + clamp(p, 0, 1) * 0.92).toFixed(4) + ")";
      }
    }
  }

  /* ---------------------------------------------------------------
     shred: progress driven by a pinned scroll
  --------------------------------------------------------------- */
  var shredPin = $("#shredPin");
  var shredStage = $("#shredStage");
  var shredPct = $("#shredPct");
  var shredState = $("#shredState");
  var passItems = $$(".pass-list li[data-pass]");
  var shredPassNames = ["0x00", "0xFF", "RANDOM"];

  function setShred(p) {
    p = clamp(p, 0, 3);
    var idx = p >= 3 ? 2 : Math.floor(p);
    var label = p >= 2.995 ? "DONE / OVERWRITTEN" : "WRITING " + shredPassNames[idx];
    if (shredState) shredState.textContent = label;
    if (shredPct) shredPct.textContent = pad(Math.round(p / 3 * 100));
    passItems.forEach(function (li, i) {
      li.classList.toggle("is-active", i === idx && p < 2.995);
      li.classList.toggle("is-done", i < idx || p >= 2.995);
    });
    if (shredStage) shredStage.classList.toggle("is-done", p >= 2.995);
    if (window.AbuShred && typeof window.AbuShred.setProgress === "function") {
      window.AbuShred.setProgress(p);
    }
  }

  if (shredPin && hasGsap && hasST && !reduce) {
    var shredMM = gsap.matchMedia();
    shredMM.add("(min-width: 981px)", function () {
      var st = ScrollTrigger.create({
        trigger: shredPin, start: "top top", end: "+=160%",
        pin: true, anticipatePin: 1,
        onUpdate: function (self) { setShred(self.progress * 3); },
        onRefresh: function (self) { setShred(self.progress * 3); },
        onEnter: function () { setShred(0); },
        onLeaveBack: function () { setShred(0); },
        onLeave: function () { setShred(3); }
      });
      setShred(0);
      return function () { st.kill(); };
    });
    shredMM.add("(max-width: 980px)", function () {
      var st = ScrollTrigger.create({
        trigger: shredStage || shredPin, start: "top 86%", end: "bottom 24%",
        onUpdate: function (self) { setShred(self.progress * 3); },
        onEnter: function () { setShred(0); },
        onLeave: function () { setShred(3); },
        onLeaveBack: function () { setShred(0); }
      });
      setShred(0);
      return function () { st.kill(); };
    });
  } else {
    setShred(3);
  }

  /* ---------------------------------------------------------------
     copy SHA-256
  --------------------------------------------------------------- */
  var copyBtn = $("#copySha");
  var shaText = $("#shaText");
  var copyTimer = null;

  function shaFeedback(ok) {
    if (!copyBtn) return;
    var label = copyBtn.querySelector("span");
    var use = copyBtn.querySelector("use");
    copyBtn.classList.toggle("is-copied", ok);
    if (label) label.textContent = ok ? "คัดลอกแล้ว" : "เลือกข้อความแล้ว";
    if (use) use.setAttribute("href", ok ? "#i-check" : "#i-copy");
    if (copyTimer) window.clearTimeout(copyTimer);
    copyTimer = window.setTimeout(function () {
      copyBtn.classList.remove("is-copied");
      if (label) label.textContent = "คัดลอก";
      if (use) use.setAttribute("href", "#i-copy");
    }, 2200);
  }

  if (copyBtn && shaText) {
    copyBtn.addEventListener("click", function () {
      var text = shaText.textContent.trim();
      var done = function () { shaFeedback(true); };
      var fail = function () {
        try {
          var range = document.createRange();
          range.selectNodeContents(shaText);
          var sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
        } catch (e) {}
        shaFeedback(false);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, fail);
      } else {
        try {
          var ta = document.createElement("textarea");
          ta.value = text;
          ta.setAttribute("readonly", "");
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          var ok = document.execCommand("copy");
          document.body.removeChild(ta);
          ok ? done() : fail();
        } catch (e) { fail(); }
      }
    });
  }

  /* ---------------------------------------------------------------
     refresh hooks
  --------------------------------------------------------------- */
  window.addEventListener("load", function () {
    if (hasST) ScrollTrigger.refresh();
  });
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function () { if (hasST) ScrollTrigger.refresh(); });
  }
  window.addEventListener("orientationchange", function () {
    window.setTimeout(function () { if (hasST) ScrollTrigger.refresh(); }, 260);
  });
})();
