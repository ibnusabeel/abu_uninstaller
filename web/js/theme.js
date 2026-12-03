(function () {
  'use strict';
  var root = document.documentElement;
  var key = 'abu-theme';
  var stored;
  try { stored = localStorage.getItem(key); } catch (e) { /* Storage may be unavailable. */ }
  var theme = stored === 'light' || stored === 'dark' ? stored :
    (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  root.setAttribute('data-theme', theme);

  document.addEventListener('DOMContentLoaded', function () {
    var button = document.getElementById('themeToggle');
    if (!button) { return; }
    function update() {
      var light = theme === 'light';
      button.setAttribute('aria-pressed', String(light));
      button.setAttribute('aria-label', 'โหมดสว่าง');
      button.innerHTML = (light ? '☀' : '☾') + ' <span>โหมดสว่าง</span>';
      var meta = document.querySelector('meta[name="theme-color"]');
      if (meta) { meta.setAttribute('content', light ? '#f5faf8' : '#05070B'); }
    }
    update();
    button.hidden = false;
    button.addEventListener('click', function () {
      theme = theme === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', theme);
      try { localStorage.setItem(key, theme); } catch (e) { /* Keep the current page usable. */ }
      update();
    });
  });
})();
