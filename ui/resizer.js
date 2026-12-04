"use strict";
// Draggable sidebar resizer shared across all .shell tabs.
// Persists preferred width in localStorage ("abu.railWidth") and resets on double-click.
(function () {
  var MIN_W = 240;
  var MAX_W = 620;
  var DEFAULT_W = 340;
  var KEY = "abu.railWidth";

  function clamp(w) {
    var maxAllowed = Math.min(MAX_W, Math.max(MIN_W, Math.floor((window.innerWidth || 1280) * 0.55)));
    return Math.max(MIN_W, Math.min(maxAllowed, Math.round(w)));
  }

  function applyWidth(w, persist) {
    var px = clamp(w);
    document.documentElement.style.setProperty("--rail-w", px + "px");
    if (persist) {
      try { localStorage.setItem(KEY, String(px)); } catch (_) {}
    }
    return px;
  }

  function loadInitial() {
    try {
      var saved = Number(localStorage.getItem(KEY));
      if (Number.isFinite(saved) && saved >= MIN_W && saved <= MAX_W) {
        applyWidth(saved, false);
      }
    } catch (_) {}
  }

  function attachHandles() {
    var rails = document.querySelectorAll(".shell > .rail");
    rails.forEach(function (rail) {
      if (rail.querySelector(".rail-resizer")) return;
      var handle = document.createElement("div");
      handle.className = "rail-resizer";
      handle.title = "Drag to resize sidebar (double-click to reset)";
      handle.setAttribute("role", "separator");
      handle.setAttribute("aria-orientation", "vertical");
      rail.appendChild(handle);

      handle.addEventListener("mousedown", function (e) {
        if (e.button !== 0) return;
        e.preventDefault();
        var rect = rail.getBoundingClientRect();
        var startX = e.clientX;
        var startW = rect.width || DEFAULT_W;
        handle.classList.add("dragging");
        document.body.classList.add("resizing-rail");

        function onMove(ev) {
          applyWidth(startW + (ev.clientX - startX), false);
        }
        function onUp(ev) {
          handle.classList.remove("dragging");
          document.body.classList.remove("resizing-rail");
          window.removeEventListener("mousemove", onMove);
          window.removeEventListener("mouseup", onUp);
          applyWidth(startW + (ev.clientX - startX), true);
        }
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
      });

      handle.addEventListener("dblclick", function (e) {
        e.preventDefault();
        applyWidth(DEFAULT_W, true);
      });
    });
  }

  loadInitial();
  window.addEventListener("DOMContentLoaded", function () {
    attachHandles();
    window.addEventListener("resize", function () {
      var cur = parseFloat(document.documentElement.style.getPropertyValue("--rail-w"));
      if (Number.isFinite(cur) && cur > 0) applyWidth(cur, false);
    });
  });

  window.ABU_RESIZER = { applyWidth: applyWidth, DEFAULT_W: DEFAULT_W, MIN_W: MIN_W, MAX_W: MAX_W };
})();
