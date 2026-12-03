(function () {
  'use strict';

  if (!window.gsap) { document.documentElement.classList.add('no-anim'); return; }
  gsap.registerPlugin(ScrollTrigger);
  if (window.SplitText) { gsap.registerPlugin(SplitText); }
  if (window.DrawSVGPlugin) { gsap.registerPlugin(DrawSVGPlugin); }

  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- watchdog: never leave the page blank ----------
     If the animation engine never gets a frame (background tab, headless
     capture, a plugin failure) the hero would stay transparent forever.
     After 2.4s, check whether anything actually moved and fall back to a
     fully visible static page. Registered before any animation work so a
     later exception cannot skip it. */
  setTimeout(function () {
    var probe = document.querySelector('.hero h1 .l1');
    if (!probe) { return; }
    if (parseFloat(getComputedStyle(probe).opacity) > 0.35) { return; }
    document.documentElement.classList.add('no-anim');
    if (window.ScrollTrigger) { try { ScrollTrigger.refresh(); } catch (e) {} }
  }, 2400);

  /* ---------- sticky nav ---------- */
  var nav = document.getElementById('nav');
  var onScroll = function () {
    if (window.scrollY > 8) { nav.classList.add('is-stuck'); }
    else { nav.classList.remove('is-stuck'); }
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* ---------- hero reveal ---------- */
  var heroItems = [].slice.call(document.querySelectorAll('.hero .will'));
  var h1lines = [].slice.call(document.querySelectorAll('.hero h1 .split'));
  if (reduce) {
    gsap.set(heroItems, { opacity: 1, y: 0 });
  } else {
    gsap.set(h1lines, { yPercent: 110, opacity: 0 });
    gsap.set(heroItems, { opacity: 0, y: 24 });
    var intro = gsap.timeline({ defaults: { ease: 'power3.out' }, delay: 0.15 });
    intro.to(h1lines, { yPercent: 0, opacity: 1, duration: 1.05, stagger: 0.11 })
         .to(heroItems, { opacity: 1, y: 0, duration: 0.8, stagger: 0.09 }, '-=0.62');
  }

  /* ---------- terminal demo ---------- */
  var log = document.getElementById('log');
  var barFill = document.getElementById('barFill');
  var barPct = document.getElementById('barPct');
  var barLabel = document.getElementById('barLabel');
  var stepEl = document.getElementById('termStep');
  var mTraces = document.getElementById('mTraces');
  var mFreed = document.getElementById('mFreed');
  var mFiles = document.getElementById('mFiles');
  var mLeft = document.getElementById('mLeft');

  var script = [
    { t: 'scan', c: 'dim',  m: 'HKLM\\SOFTWARE\\...\\Uninstall  ·  2 341 keys' },
    { t: 'hit',  c: 'ok',   m: 'Adobe Illustrator 2025  ·  16 traces' },
    { t: 'kill', c: 'warn', m: 'Illustrator.exe (pid 11284) terminated' },
    { t: 'wipe', c: 'ok',   m: '3 passes  ·  0x00 > 0xFF > random' },
    { t: 'reg',  c: 'ok',   m: 'HKLM\\SOFTWARE\\Adobe\\Illustrator\\29.0 removed' },
    { t: 'svc',  c: 'ok',   m: 'AdobeGenuineMonitor  ·  stopped + deleted' },
    { t: 'task', c: 'ok',   m: '\\Adobe\\Acrobat Update Task deleted' },
    { t: 'done', c: 'ok',   m: '16 traces purged  ·  11.4 GB freed' }
  ];

  var steps = [
    'wiping C:\\Program Files\\Adobe\\Adobe Illustrator 2025\\Plug-ins',
    'wiping C:\\ProgramData\\Adobe\\Illustrator_29',
    'wiping C:\\Users\\ibnus\\AppData\\Roaming\\Adobe\\Illustrator',
    'rewriting HKLM\\SOFTWARE\\Adobe\\Illustrator\\29.0',
    'deleting service AdobeGenuineMonitor',
    'deleting task \\Adobe\\Acrobat Update Task',
    'finalising  ·  flushing volume cache'
  ];

  var nodes = script.map(function (row) {
    var line = document.createElement('div');
    line.className = 'ln';
    var tag = document.createElement('span');
    tag.className = 't ' + row.c;
    tag.textContent = row.t;
    var msg = document.createElement('span');
    msg.className = 'm';
    msg.textContent = row.m;
    line.appendChild(tag);
    line.appendChild(msg);
    log.appendChild(line);
    return line;
  });

  var caret = document.createElement('div');
  caret.className = 'ln';
  caret.innerHTML = '<span class="t dim">$</span><span class="m"><i class="caret"></i></span>';
  log.appendChild(caret);

  var counter = { traces: 0, freed: 0, files: 0, left: 0 };
  var fmtFreed = function (gb) {
    if (gb < 1) { return Math.round(gb * 1024) + ' MB'; }
    return (Math.round(gb * 10) / 10).toFixed(1) + ' GB';
  };
  var paintCounters = function () {
    mTraces.textContent = Math.round(counter.traces);
    mFreed.textContent = fmtFreed(counter.freed);
    mFiles.textContent = Math.round(counter.files).toLocaleString('en-US').replace(/,/g, ' ');
    mLeft.textContent = Math.round(counter.left);
  };
  paintCounters();

  var termTl = null;

  var buildTerm = function () {
    var tl = gsap.timeline({
      repeat: -1,
      repeatDelay: 2.4,
      onRepeat: function () {
        gsap.set(nodes, { opacity: 0 });
        gsap.set(barFill, { width: 0 });
        counter.traces = 0; counter.freed = 0; counter.files = 0; counter.left = 0;
        paintCounters();
        barPct.textContent = '0.0%';
      }
    });

    if (reduce) {
      gsap.set(nodes, { opacity: 1 });
      gsap.set(barFill, { width: '68%' });
      barPct.textContent = '68.0%';
      counter.traces = 16; counter.freed = 11.4; counter.files = 26477; counter.left = 0;
      paintCounters();
      return null;
    }

    tl.to(barFill, { width: '68%', duration: 4.6, ease: 'power1.inOut' }, 0)
      .to(barPct, { textContent: '68.0%', snap: { textContent: 0.1 }, duration: 4.6, ease: 'power1.inOut',
                    onUpdate: function () { barPct.textContent = (this.progress() * 68).toFixed(1) + '%'; } }, 0)
      .to(counter, { traces: 16, duration: 3.4, ease: 'power1.out', onUpdate: paintCounters }, 0.2)
      .to(counter, { freed: 11.4, duration: 4.2, ease: 'power1.inOut', onUpdate: paintCounters }, 0.3)
      .to(counter, { files: 26477, duration: 4.4, ease: 'power1.inOut', onUpdate: paintCounters }, 0.2)
      .to(counter, { left: 11, duration: 1.2, ease: 'power2.out', onUpdate: paintCounters }, 0.1)
      .to(counter, { left: 0, duration: 0.8, ease: 'power2.out', onUpdate: paintCounters }, 3.6)
      .to(barLabel, { textContent: 'ERASING FILE 26 477 / 26 477', duration: 0.01 }, 4.4);

    nodes.forEach(function (node, i) {
      tl.to(node, { opacity: 1, duration: 0.22, ease: 'none' }, 0.35 + i * 0.55);
    });
    steps.forEach(function (label, i) {
      tl.call(function () { stepEl.textContent = label; }, null, 0.4 + i * 0.62);
    });
    tl.to({}, { duration: 1.6 });
    return tl;
  };

  termTl = buildTerm();

  if (termTl) {
    ScrollTrigger.create({
      trigger: '#term',
      start: 'top 92%',
      end: 'bottom 8%',
      onEnter: function () { termTl.play(); },
      onEnterBack: function () { termTl.play(); },
      onLeave: function () { termTl.pause(); },
      onLeaveBack: function () { termTl.pause(); }
    });
  }

  /* ---------- generic reveals ---------- */
  var reveals = [].slice.call(document.querySelectorAll('.will')).filter(function (el) {
    return !el.closest('.hero');
  });

  if (reduce) {
    gsap.set(reveals, { opacity: 1, y: 0 });
  } else {
    gsap.set(reveals, { opacity: 0, y: 26 });
    ScrollTrigger.batch(reveals, {
      start: 'top 88%',
      once: true,
      onEnter: function (batch) {
        gsap.to(batch, { opacity: 1, y: 0, duration: 0.72, stagger: 0.07, ease: 'power3.out', overwrite: true });
      }
    });
  }

  /* ---------- rail ink ---------- */
  var railInk = document.getElementById('railInk');
  if (railInk && !reduce) {
    gsap.fromTo(railInk, { scaleX: 0 }, {
      scaleX: 1, ease: 'none',
      scrollTrigger: { trigger: '#how .steps', start: 'top 78%', end: 'bottom 62%', scrub: 0.6 }
    });
  } else if (railInk) {
    gsap.set(railInk, { scaleX: 1 });
  }

  /* ---------- byte visualisation ---------- */
  var viz = document.getElementById('bytesViz');
  var byteStat = document.getElementById('byteStat');
  if (viz) {
    var cells = [];
    var grids = [].slice.call(viz.querySelectorAll('.grid'));
    grids.forEach(function (grid, pass) {
      for (var i = 0; i < 16; i++) {
        var b = document.createElement('i');
        grid.appendChild(b);
        cells.push({ el: b, pass: pass, idx: i });
      }
    });

    /* Each pass must read as a different byte pattern with animation OFF:
       0x00 = hollow cell, 0xFF = solid green, random = mixed bright values. */
    var randColor = function (i) {
      var pool = ['#00C48C', '#0E7C61', '#46C8FF', '#12806F', '#0A5A46'];
      return pool[(i * 5 + 1) % pool.length];
    };
    cells.forEach(function (c) {
      if (c.pass === 0) { c.el.className = 'z'; }
      else if (c.pass === 1) { c.el.className = 'o'; }
      else if ((c.idx * 7 + 3) % 4 === 0) { c.el.className = 'z'; }
      else { c.el.className = 'r'; c.el.style.background = randColor(c.idx); }
    });
    byteStat.textContent = '768 / 768 BYTES';

    if (!reduce) {
      gsap.from(cells.map(function (c) { return c.el; }), {
        opacity: 0, y: 6, duration: 0.45, ease: 'power2.out',
        stagger: { each: 0.008, from: 'start' },
        scrollTrigger: { trigger: viz, start: 'top 82%', once: true }
      });
    }
  }

  /* ---------- download feedback ---------- */
  var dlLinks = [].slice.call(document.querySelectorAll('a[download]'));
  dlLinks.forEach(function (link) {
    link.addEventListener('click', function () {
      var name = link.getAttribute('href').split('/').pop();
      var toast = document.createElement('div');
      toast.textContent = 'กำลังดาวน์โหลด ' + name;
      toast.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translate(-50%,12px);z-index:60;' +
        'background:#00E5A0;color:#04120C;font:600 13px/1 var(--sans);padding:13px 20px;border-radius:9px;' +
        'box-shadow:0 18px 44px -14px rgba(0,229,160,.6);opacity:0';
      document.body.appendChild(toast);
      gsap.to(toast, { opacity: 1, y: 0, duration: 0.28, ease: 'power2.out' });
      gsap.to(toast, { opacity: 0, y: 8, duration: 0.3, delay: 2.2, onComplete: function () { toast.remove(); } });
    });
  });

  /* ---------- faq open state ---------- */
  var facts = [].slice.call(document.querySelectorAll('details'));
  facts.forEach(function (d) {
    d.addEventListener('toggle', function () {
      if (!d.open || reduce) { return; }
      gsap.from(d.querySelector('p'), { opacity: 0, y: -4, duration: 0.28, ease: 'power2.out' });
    });
  });

  /* ---------- refresh after fonts ---------- */
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function () { ScrollTrigger.refresh(); });
  }
})();