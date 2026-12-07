function formatMMSS(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = String(Math.floor(s / 60)).padStart(2, "0");
  const r = String(s % 60).padStart(2, "0");
  return `${m}:${r}`;
}

function refreshPopup() {
  chrome.runtime.sendMessage({ type: "GET_POPUP_STATE" }, (res) => {
    if (chrome.runtime.lastError || !res) return;

    const limitMins = res.limitMinutes || Math.round((res.limitSeconds || 1200) / 60);
    document.getElementById("popup-subtitle").textContent = `${limitMins}-min daily Instagram limit`;
    document.getElementById("limit-sub").textContent = `of ${formatMMSS(res.limitSeconds)} max`;

    document.getElementById("time-used").textContent = formatMMSS(res.usedSeconds);
    document.getElementById("item-count").textContent = String(res.itemCount);
    document.getElementById("split-count").textContent =
      `${res.reelsCount || 0} reels · ${res.postsCount || 0} posts`;

    const pct = Math.min(100, Math.round((res.usedSeconds / Math.max(1, res.limitSeconds)) * 100));
    document.getElementById("progress-fill").style.width = `${pct}%`;

    const dot = document.getElementById("native-dot");
    const status = document.getElementById("native-status");
    if (res.nativeStatus?.connected) {
      dot.className = "dot ok";
      status.textContent = "Desktop Bunny Overlay: Connected";
    } else {
      dot.className = "dot warn";
      status.textContent = "In-Page Bunny Mode (run setup.bat for desktop overlay)";
    }

    if (res.overLimit) {
      document.getElementById("hint-text").textContent = `Daily ${limitMins}-min limit reached — Bunny Guard active!`;
    } else if (res.onBreak && res.breakUntilTs) {
      const rem = Math.max(0, Math.ceil((res.breakUntilTs - Date.now()) / 1000));
      document.getElementById("hint-text").textContent = `Bunny Break active — resumes in ${formatMMSS(rem)}`;
    } else if (res.breakEnabled) {
      const rem = Math.max(0, (res.breakIntervalMinutes || 8) * 60 - (res.secondsSinceBreak || 0));
      const bDur = res.breakDurationMinutes || 2;
      document.getElementById("hint-text").textContent = `Next ${bDur}m bunny break in ${formatMMSS(rem)}`;
    } else {
      document.getElementById("hint-text").textContent = "";
    }
  });
}

document.getElementById("dashboard-btn").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "OPEN_DASHBOARD" }, () => {
    window.close();
  });
});

document.getElementById("preview-btn").addEventListener("click", () => {
  const hint = document.getElementById("hint-text");
  hint.textContent = "Here comes the bunny!";
  chrome.runtime.sendMessage({ type: "PREVIEW_BUNNY" }, (res) => {
    if (!res?.ok) {
      hint.textContent = "Open any webpage tab to preview the bunny.";
    }
  });
});

refreshPopup();
setInterval(refreshPopup, 1000);
