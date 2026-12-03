"use strict";
// One router for every top-level tab, so each feature module only owns its
// own view instead of toggling its neighbours. Modules react to "abu:tab".
(function () {
  var VIEWS = { apps: "viewApps", startup: "viewStartup", procs: "viewProcs", services: "viewServices", utility: "viewUtility" };

  function show(name) {
    var key = VIEWS[name] ? name : "apps";
    Object.keys(VIEWS).forEach(function (k) {
      var el = document.getElementById(VIEWS[k]);
      if (el) el.classList.toggle("hidden", k !== key);
    });
    document.querySelectorAll("#tabs .tab").forEach(function (b) {
      b.classList.toggle("active", b.dataset.tab === key);
    });
    document.dispatchEvent(new CustomEvent("abu:tab", { detail: key }));
  }

  window.AbuTabs = { show: show, views: VIEWS };

  window.addEventListener("DOMContentLoaded", function () {
    document.querySelectorAll("#tabs .tab").forEach(function (b) {
      b.addEventListener("click", function () { show(b.dataset.tab); });
    });
  });
})();
