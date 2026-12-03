"use strict";
// A check only reports availability; the backend opens a fixed official site on request.
(function () {
  const el = id => document.getElementById(id);
  let pending = null, manual = false, dismissed = false, lastResult = null;
  const modal = el("updateModal"), badge = el("updateBadge"), status = el("updateStatus");
  const checkButton = el("updateCheck"), download = el("updateDownload");
  function valid(r) {
    return r && typeof r.current_version === "string" && r.current_version.trim() &&
      typeof r.latest_version === "string" && r.latest_version.trim() &&
      typeof r.update_available === "boolean" && typeof r.release_notes === "string";
  }
  function showResult(r) {
    status.textContent = r.update_available
      ? "Update available: " + r.latest_version + " (installed: " + r.current_version + ")."
      : "You're up to date. Installed: " + r.current_version + "; latest: " + r.latest_version + ".";
    el("updateNotes").textContent = r.release_notes || "No release notes provided.";
    el("updateNotesWrap").classList.toggle("hidden", !r.update_available);
    download.classList.toggle("hidden", !r.update_available);
  }
  function check(userInitiated) {
    if (userInitiated) {
      manual = true;
      dismissed = false;
      lastResult = null;
      download.classList.add("hidden");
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
      }).catch(() => {
        // A failed background check must not interrupt normal startup.
        if (manual || !modal.classList.contains("hidden")) status.textContent = "Could not check for updates. Check your connection and try again.";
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
    modal.classList.add("hidden");
    dismissed = true;
    badge.classList.add("hidden");
    el("updateOpen").focus();
  }
  el("updateOpen").addEventListener("click", open);
  el("updateClose").addEventListener("click", close);
  el("updateCloseX").addEventListener("click", close);
  checkButton.addEventListener("click", () => check(true));
  download.addEventListener("click", async () => {
    download.disabled = true;
    try {
      if (!await window.__TAURI__.core.invoke("open_update_download")) throw new Error("Open failed");
    } catch (_) { status.textContent = "Could not open the official download page. Please try again."; }
    finally { download.disabled = false; }
  });
  modal.addEventListener("keydown", e => { if (e.key === "Escape") close(); });
  // Start independently of the app's potentially long-running startup work.
  check(false);
})();
