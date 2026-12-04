"use strict";
// Automatic update popup + verified in-app download & self-installer.
(function () {
  const el = id => document.getElementById(id);
  let pending = null, manual = false, dismissed = false, installing = false, lastResult = null;

  const modal = el("updateModal"), badge = el("updateBadge"), status = el("updateStatus");
  const title = el("updateTitle");
  const checkButton = el("updateCheck"), download = el("updateDownload"), installBtn = el("updateInstall");
  const progWrap = el("updateProgressWrap"), barFill = el("updateBarFill");
  const phaseEl = el("updatePhase"), pctEl = el("updatePct");

  function fmtBytes(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + " B";
    const u = ["KB", "MB", "GB"];
    let i = -1;
    do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
    return (n >= 100 ? n.toFixed(0) : n.toFixed(n >= 10 ? 1 : 2)) + " " + u[i];
  }

  function valid(r) {
    return r && typeof r.current_version === "string" && r.current_version.trim() &&
      typeof r.latest_version === "string" && r.latest_version.trim() &&
      typeof r.update_available === "boolean" && typeof r.release_notes === "string";
  }

  function showResult(r) {
    if (title) title.textContent = r.update_available ? "UPDATE AVAILABLE · v" + r.latest_version : "APP UPDATES";
    status.textContent = r.update_available
      ? "Update available: v" + r.latest_version + " (installed: v" + r.current_version + ")."
      : "You're up to date. Installed: " + r.current_version + "; latest: " + r.latest_version + ".";
    el("updateNotes").textContent = r.release_notes || "No release notes provided.";
    el("updateNotesWrap").classList.toggle("hidden", !r.update_available);
    download.classList.toggle("hidden", !r.update_available);
    if (installBtn) installBtn.classList.toggle("hidden", !r.update_available);
    if (progWrap && !installing) progWrap.classList.add("hidden");
  }

  function check(userInitiated) {
    if (installing) return Promise.resolve();
    if (userInitiated) {
      manual = true;
      dismissed = false;
      lastResult = null;
      download.classList.add("hidden");
      if (installBtn) installBtn.classList.add("hidden");
      if (progWrap) progWrap.classList.add("hidden");
      el("updateNotesWrap").classList.add("hidden");
      badge.classList.add("hidden");
      status.textContent = "Checking for updates…";
    }
    if (pending) return pending;
    checkButton.disabled = true;
    pending = Promise.resolve().then(() => window.__TAURI__.core.invoke("check_for_updates"))
      .then(r => {
        if (!valid(r)) throw new Error("Invalid update response");
        lastResult = r;
        showResult(r);
        badge.classList.toggle("hidden", !r.update_available || dismissed);
        // Automatically pop up the update dialog when a newer version is available
        // unless the user already dismissed it during this check.
        if (r.update_available && !dismissed) {
          modal.classList.remove("hidden");
        }
      }).catch(() => {
        // A failed background check must not interrupt normal startup.
        if (manual || !modal.classList.contains("hidden")) {
          status.textContent = "Could not check for updates. Check your connection and try again.";
        }
      }).finally(() => { pending = null; manual = false; checkButton.disabled = false; });
    return pending;
  }

  function open() {
    modal.classList.remove("hidden");
    if (lastResult) showResult(lastResult);
    else if (pending) status.textContent = "Checking for updates…";
    el("updateCloseX").focus();
  }

  function close() {
    if (installing) return;
    modal.classList.add("hidden");
    dismissed = true;
    badge.classList.add("hidden");
    el("updateOpen").focus();
  }

  async function runInAppUpdate() {
    if (installing) return;
    installing = true;
    if (installBtn) { installBtn.disabled = true; installBtn.textContent = "UPDATING…"; }
    checkButton.disabled = true;
    download.disabled = true;
    el("updateClose").disabled = true;
    el("updateCloseX").disabled = true;

    if (progWrap) progWrap.classList.remove("hidden");
    if (barFill && barFill.style) barFill.style.width = "2%";
    if (phaseEl) phaseEl.textContent = "Connecting to uninstaller.abuc0de.com…";
    if (pctEl) pctEl.textContent = "0%";
    status.textContent = "Downloading & verifying update…";

    try {
      const res = await window.__TAURI__.core.invoke("install_update");
      if (barFill && barFill.style) barFill.style.width = "100%";
      if (pctEl) pctEl.textContent = "100%";
      if (phaseEl) phaseEl.textContent = "Restarting…";
      status.textContent = (res && res.message) ? res.message : "Update installed — restarting…";
    } catch (err) {
      installing = false;
      if (installBtn) { installBtn.disabled = false; installBtn.textContent = "RETRY INSTALL"; }
      checkButton.disabled = false;
      download.disabled = false;
      el("updateClose").disabled = false;
      el("updateCloseX").disabled = false;
      status.textContent = "Auto-install failed: " + String(err) + ". You can retry or use OPEN WEBSITE.";
    }
  }

  if (window.__TAURI__ && window.__TAURI__.event && typeof window.__TAURI__.event.listen === "function") {
    window.__TAURI__.event.listen("update:progress", ev => {
      const p = ev && ev.payload;
      if (!p) return;
      if (progWrap) progWrap.classList.remove("hidden");
      const pct = Math.max(0, Math.min(100, Number(p.percent) || 0));
      if (barFill && barFill.style) barFill.style.width = pct + "%";
      if (pctEl) pctEl.textContent = pct + "%";
      if (phaseEl) {
        if (p.phase === "downloading") {
          phaseEl.textContent = p.totalBytes > 0
            ? "Downloading " + fmtBytes(p.downloadedBytes) + " / " + fmtBytes(p.totalBytes)
            : "Downloading " + fmtBytes(p.downloadedBytes);
        } else if (p.phase === "verifying") {
          phaseEl.textContent = "Verifying SHA-256 & executable signature…";
        } else if (p.phase === "installing") {
          phaseEl.textContent = "Installing update in place…";
        } else if (p.phase === "done") {
          phaseEl.textContent = "Restarting into new version…";
        }
      }
    });
  }

  el("updateOpen").addEventListener("click", open);
  el("updateClose").addEventListener("click", close);
  el("updateCloseX").addEventListener("click", close);
  checkButton.addEventListener("click", () => check(true));
  if (installBtn) installBtn.addEventListener("click", runInAppUpdate);
  download.addEventListener("click", async () => {
    download.disabled = true;
    try {
      if (!await window.__TAURI__.core.invoke("open_update_download")) throw new Error("Open failed");
    } catch (_) {
      status.textContent = "Could not open the official download page. Please try again.";
    } finally {
      download.disabled = false;
    }
  });
  modal.addEventListener("keydown", e => { if (e.key === "Escape") close(); });

  // Start independently of the app's potentially long-running startup work.
  check(false);
})();
