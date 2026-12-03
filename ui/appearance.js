"use strict";

// Keep preferences local to this WebView. Storage can be unavailable in restricted contexts.
(() => {
  const theme = document.getElementById("themeSelect");
  const font = document.getElementById("fontSelect");
  const allowedThemes = ["dark", "light"];
  const allowedSizes = ["1", "1.2", "1.4"];
  function read(key, allowed, fallback) {
    try { const value = localStorage.getItem(key); return allowed.includes(value) ? value : fallback; }
    catch (_) { return fallback; }
  }
  function save(key, value) { try { localStorage.setItem(key, value); } catch (_) { /* session-only */ } }
  function apply() {
    document.documentElement.dataset.theme = theme.value;
    document.documentElement.style.setProperty("--font-scale", font.value);
  }
  theme.value = read("abu.theme", allowedThemes, "dark");
  font.value = read("abu.fontScale", allowedSizes, "1.2");
  apply();
  theme.addEventListener("change", () => { apply(); save("abu.theme", theme.value); });
  font.addEventListener("change", () => { apply(); save("abu.fontScale", font.value); });
})();
