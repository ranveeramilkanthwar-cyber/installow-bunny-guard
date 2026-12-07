const RING_CIRCUMFERENCE = 2 * Math.PI * 58;

function formatMMSS(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = String(Math.floor(s / 60)).padStart(2, "0");
  const r = String(s % 60).padStart(2, "0");
  return `${m}:${r}`;
}

function getPast7DateKeys(todayStr) {
  const [y, m, d] = todayStr.split("-").map(Number);
  const base = new Date(y, m - 1, d);
  const keys = [];
  for (let i = 6; i >= 0; i--) {
    const dt = new Date(base);
    dt.setDate(base.getDate() - i);
    const ky = dt.getFullYear();
    const km = String(dt.getMonth() + 1).padStart(2, "0");
    const kd = String(dt.getDate()).padStart(2, "0");
    keys.push({
      key: `${ky}-${km}-${kd}`,
      label: i === 0 ? "Today" : dt.toLocaleDateString([], { weekday: "short" })
    });
  }
  return keys;
}

function formatReadableItemId(rawId) {
  const parts = String(rawId || "").split(":");
  if (parts.length >= 2) return parts.slice(1).join(":");
  return String(rawId || "");
}

function renderDashboard(data) {
  if (!data || !data.stats) return;
  const {
    stats,
    limitSeconds,
    limitMinutes,
    breakEnabled,
    breakIntervalMinutes,
    breakIntervalSeconds,
    breakDurationMinutes,
    onBreak,
    breakUntilTs,
    overLimit,
    history,
    accessibilityEnabled,
    overlayEnabled,
    batteryUnrestricted,
    notificationsEnabled,
    usageAccessEnabled,
    activeTargetLabel,
    lastObservedPkg
  } = data;

  const minsLimit = limitMinutes || 20;
  const breakMins = breakIntervalMinutes || 8;
  const breakDurMins = breakDurationMinutes || 2;

  document.getElementById("today-date").textContent = new Date().toLocaleDateString([], {
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric"
  });

  document.getElementById("account-pill").textContent = activeTargetLabel
    ? `Watching: ${activeTargetLabel}`
    : (stats.igHandle || "App & Chrome");

  const statusChip = document.getElementById("guard-status-chip");
  if (overLimit) {
    statusChip.textContent = "Limit Reached — Bunny Guard Blocking";
    statusChip.className = "status-chip over";
  } else if (onBreak) {
    const remBreak = Math.max(0, Math.ceil((breakUntilTs - Date.now()) / 1000));
    statusChip.textContent = `On ${breakDurMins}m Bunny Break (${formatMMSS(remBreak)} left)`;
    statusChip.className = "status-chip over";
  } else {
    statusChip.textContent = `Within Daily ${minsLimit}m Limit`;
    statusChip.className = "status-chip";
  }

  // Permissions / Setup Card
  const setupCard = document.getElementById("setup-card");
  const dot = document.getElementById("native-dot");
  const nativeText = document.getElementById("native-text");
  const setupSub = document.getElementById("setup-sub");
  const permList = document.getElementById("perm-list");
  const setupActions = document.getElementById("setup-actions");
  const setupTip = document.getElementById("setup-tip");

  const setPermRow = (btnId, badgeId, ok) => {
    const row = document.getElementById(btnId);
    const badge = document.getElementById(badgeId);
    if (row) row.classList.toggle("ok", Boolean(ok));
    if (badge) badge.textContent = ok ? "Allowed ✓" : "Tap to Allow";
  };
  setPermRow("perm-notif-btn", "perm-notif-badge", notificationsEnabled);
  setPermRow("perm-overlay-btn", "perm-overlay-badge", overlayEnabled);
  setPermRow("perm-battery-btn", "perm-battery-badge", batteryUnrestricted);
  setPermRow("perm-usage-btn", "perm-usage-badge", usageAccessEnabled);
  setPermRow("perm-a11y-btn", "perm-a11y-badge", accessibilityEnabled);

  const allCoreReady = Boolean(
    accessibilityEnabled && overlayEnabled && batteryUnrestricted && notificationsEnabled && usageAccessEnabled
  );
  const detectorReady = Boolean(accessibilityEnabled || usageAccessEnabled);
  const diagSuffix = lastObservedPkg ? ` • Last seen: ${lastObservedPkg}` : "";

  if (allCoreReady) {
    dot.className = "dot ok";
    nativeText.textContent = "All Permissions Active ✓ (App + Chrome)";
    setupCard.classList.add("ready");
    setupSub.textContent = `Running in background — watching Instagram App & Chrome automatically.${diagSuffix}`;
    permList.classList.add("hidden");
    setupActions.classList.add("hidden");
    setupTip.classList.add("hidden");
  } else if (detectorReady && overlayEnabled) {
    dot.className = "dot ok";
    nativeText.textContent = accessibilityEnabled
      ? "App + Chrome Guard Active"
      : "Instagram App Guard Active (Add #5 for Reels/Chrome)";
    setupCard.classList.remove("ready");
    setupSub.textContent = `Enable any remaining steps for full Reels/Posts counting & background reliability.${diagSuffix}`;
    permList.classList.remove("hidden");
    setupActions.classList.remove("hidden");
    setupTip.classList.toggle("hidden", Boolean(accessibilityEnabled));
  } else {
    dot.className = "dot warn";
    nativeText.textContent = "Setup Needed (Tap steps below)";
    setupCard.classList.remove("ready");
    setupSub.textContent = "Allow these permissions so Bunny Guard works automatically in the background over Instagram & Chrome.";
    permList.classList.remove("hidden");
    setupActions.classList.remove("hidden");
    setupTip.classList.remove("hidden");
  }

  // Time Ring
  const used = stats.usedSeconds || 0;
  const remaining = Math.max(0, limitSeconds - used);
  const ratio = Math.min(1, used / Math.max(1, limitSeconds));
  const ring = document.getElementById("ring-progress");
  ring.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - ratio));
  ring.style.stroke = overLimit ? "#e0315a" : "#ff5f9e";

  document.getElementById("time-used").textContent = formatMMSS(used);
  document.getElementById("ring-max").textContent = `of ${formatMMSS(limitSeconds)}`;
  document.getElementById("time-remaining").textContent = overLimit
    ? "00:00 left — resets at 12:01 AM"
    : `${formatMMSS(remaining)} remaining today`;
  document.getElementById("chart-limit-sub").textContent = `${minsLimit}-min daily limit line`;

  const limitInput = document.getElementById("limit-input");
  if (limitInput && document.activeElement !== limitInput) {
    limitInput.value = String(minsLimit);
  }
  document.querySelectorAll(".preset-btn").forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.mins) === minsLimit);
  });

  // Break controls sync
  const breakCheckbox = document.getElementById("break-enabled");
  if (breakCheckbox) breakCheckbox.checked = breakEnabled !== false;

  const breakInput = document.getElementById("break-input");
  if (breakInput && document.activeElement !== breakInput) {
    breakInput.value = String(breakMins);
  }
  const breakDurInput = document.getElementById("break-duration-input");
  if (breakDurInput && document.activeElement !== breakDurInput) {
    breakDurInput.value = String(breakDurMins);
  }
  document.querySelectorAll(".break-preset-btn").forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.bmins) === breakMins);
  });
  document.querySelectorAll(".break-dur-btn").forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.dmins) === breakDurMins);
  });

  const breakInline = document.getElementById("break-status-inline");
  const dashCloseWrap = document.getElementById("dash-break-close-wrap");
  if (dashCloseWrap) {
    dashCloseWrap.classList.toggle("hidden", !(onBreak && breakUntilTs));
  }
  if (breakInline) {
    if (breakEnabled === false) {
      breakInline.textContent = "Break disabled";
    } else if (onBreak && breakUntilTs) {
      const rem = Math.max(0, Math.ceil((breakUntilTs - Date.now()) / 1000));
      breakInline.textContent = `4 bunnies playing (${formatMMSS(rem)} left)`;
    } else {
      const untilBreak = Math.max(0, (breakIntervalSeconds || breakMins * 60) - (stats.secondsSinceBreak || 0));
      breakInline.textContent = `Next ${breakDurMins}m break in ${formatMMSS(untilBreak)}`;
    }
  }

  document.getElementById("total-items").textContent = String(stats.itemCount || 0);
  document.getElementById("reels-count").textContent = String(stats.reelsCount || 0);
  document.getElementById("posts-count").textContent = String(stats.postsCount || 0);
  document.getElementById("opens-blocks").textContent = `${stats.opensCount || 0} / ${stats.blockedCount || 0}`;

  // 7-day chart
  const chartEl = document.getElementById("weekly-chart");
  chartEl.innerHTML = "";
  const days = getPast7DateKeys(stats.date);
  for (const day of days) {
    const entry = day.key === stats.date ? stats : history?.[day.key];
    const sec = entry?.usedSeconds || 0;
    const mins = Math.round(sec / 60);
    const pct = Math.min(100, Math.round((sec / Math.max(1, limitSeconds)) * 100));

    const col = document.createElement("div");
    col.className = "bar-col";

    const val = document.createElement("span");
    val.className = "bar-val";
    val.textContent = `${mins}m`;

    const track = document.createElement("div");
    track.className = "bar-track";

    const fill = document.createElement("div");
    fill.className = `bar-fill${sec >= limitSeconds ? " full" : ""}`;
    fill.style.height = `${Math.max(sec > 0 ? 6 : 0, pct)}%`;
    track.appendChild(fill);

    const lbl = document.createElement("span");
    lbl.className = "bar-day";
    lbl.textContent = day.label;

    col.appendChild(val);
    col.appendChild(track);
    col.appendChild(lbl);
    chartEl.appendChild(col);
  }

  // Activity events
  const eventsEl = document.getElementById("events-list");
  eventsEl.innerHTML = "";
  const events = Array.isArray(stats.events) ? stats.events : [];
  if (events.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty-state";
    empty.textContent = "No Instagram activity recorded today yet.";
    eventsEl.appendChild(empty);
  } else {
    for (const ev of events) {
      const li = document.createElement("li");
      li.className = `list-item${ev.kind === "block" ? " block" : ev.kind === "break" ? " break" : ""}`;
      const text = document.createElement("span");
      text.textContent = ev.label;
      const tm = document.createElement("span");
      tm.className = "list-time";
      tm.textContent = ev.time || "";
      li.appendChild(text);
      li.appendChild(tm);
      eventsEl.appendChild(li);
    }
  }

  // Recent items
  const recentEl = document.getElementById("recent-items");
  recentEl.innerHTML = "";
  const recent = Array.isArray(stats.recentItems) ? stats.recentItems : [];
  if (recent.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "Watch reels or scroll posts on Instagram App or Chrome and they will appear here.";
    recentEl.appendChild(empty);
  } else {
    for (const item of recent) {
      const chip = document.createElement("div");
      chip.className = "recent-chip";
      const tag = document.createElement("span");
      tag.className = `tag ${item.kind === "reel" ? "reel" : "post"}`;
      tag.textContent = item.kind === "reel" ? "Reel" : "Post";
      const idSpan = document.createElement("span");
      idSpan.className = "recent-id";
      idSpan.textContent = formatReadableItemId(item.id);
      const tm = document.createElement("span");
      tm.className = "list-time";
      tm.textContent = item.time || "";
      chip.appendChild(tag);
      chip.appendChild(idSpan);
      chip.appendChild(tm);
      recentEl.appendChild(chip);
    }
  }
}

window.__onAndroidState = function (jsonStr) {
  try {
    renderDashboard(JSON.parse(jsonStr));
  } catch (e) {}
};

function loadDashboard() {
  if (window.AndroidBridge) {
    try {
      renderDashboard(JSON.parse(window.AndroidBridge.getState()));
    } catch (e) {}
  }
}

function saveLimitMinutes(rawVal) {
  const parsed = Math.max(1, Math.min(240, Math.round(Number(rawVal) || 20)));
  if (window.AndroidBridge) {
    const res = JSON.parse(window.AndroidBridge.setDailyLimit(parsed));
    if (res?.ok) {
      document.getElementById("limit-input").value = String(res.limitMinutes);
      const fb = document.getElementById("limit-feedback");
      if (fb) {
        fb.textContent = `Saved (${res.limitMinutes}m/day)`;
        setTimeout(() => { fb.textContent = ""; }, 2200);
      }
      loadDashboard();
    }
  }
}

function saveBreakSettings(intervalVal, durationVal, enabledVal) {
  const enabled = enabledVal !== undefined ? Boolean(enabledVal) : document.getElementById("break-enabled").checked;
  const interval = Math.max(1, Math.min(120, Math.round(Number(intervalVal ?? document.getElementById("break-input").value) || 8)));
  const dur = Math.max(1, Math.min(30, Math.round(Number(durationVal ?? document.getElementById("break-duration-input").value) || 2)));
  if (window.AndroidBridge) {
    const res = JSON.parse(window.AndroidBridge.setBreakSettings(enabled, interval, dur));
    if (res?.ok) {
      document.getElementById("break-input").value = String(res.breakIntervalMinutes);
      document.getElementById("break-duration-input").value = String(res.breakDurationMinutes);
      document.getElementById("break-enabled").checked = Boolean(res.breakEnabled);
      const fb = document.getElementById("break-feedback");
      if (fb) {
        fb.textContent = res.breakEnabled
          ? `Saved (${res.breakDurationMinutes}m every ${res.breakIntervalMinutes}m)`
          : "Break paused";
        setTimeout(() => { fb.textContent = ""; }, 2400);
      }
      loadDashboard();
    }
  }
}

document.getElementById("save-limit-btn").addEventListener("click", () => {
  saveLimitMinutes(document.getElementById("limit-input").value);
});
document.querySelectorAll(".preset-btn").forEach((btn) => {
  btn.addEventListener("click", () => saveLimitMinutes(btn.dataset.mins));
});

document.getElementById("save-break-btn").addEventListener("click", () => saveBreakSettings());
document.getElementById("break-enabled").addEventListener("change", (e) => {
  saveBreakSettings(undefined, undefined, e.currentTarget.checked);
});
document.querySelectorAll(".break-preset-btn").forEach((btn) => {
  btn.addEventListener("click", () => saveBreakSettings(btn.dataset.bmins, undefined, true));
});
document.querySelectorAll(".break-dur-btn").forEach((btn) => {
  btn.addEventListener("click", () => saveBreakSettings(undefined, btn.dataset.dmins, true));
});

document.getElementById("open-insta-app-btn").addEventListener("click", () => {
  window.AndroidBridge?.openInstagramAppAction();
});
document.getElementById("open-insta-chrome-btn").addEventListener("click", () => {
  window.AndroidBridge?.openInstagramChromeAction();
});
document.getElementById("preview-bunny-btn").addEventListener("click", () => {
  window.AndroidBridge?.previewBunny();
});
document.getElementById("preview-break-btn").addEventListener("click", () => {
  const fb = document.getElementById("break-feedback");
  if (fb) {
    fb.textContent = "4 bunnies playing (25s preview)...";
    setTimeout(() => { if (fb.textContent.includes("preview")) fb.textContent = ""; }, 3000);
  }
  window.AndroidBridge?.previewBreak(25);
});
document.getElementById("start-break-now-btn").addEventListener("click", () => {
  window.AndroidBridge?.startBreakNow();
  loadDashboard();
});

document.getElementById("perm-notif-btn").addEventListener("click", () => {
  window.AndroidBridge?.requestNotificationPermission();
});
document.getElementById("perm-overlay-btn").addEventListener("click", () => {
  window.AndroidBridge?.openOverlaySettings();
});
document.getElementById("perm-battery-btn").addEventListener("click", () => {
  window.AndroidBridge?.openBatterySettings();
});
document.getElementById("perm-usage-btn").addEventListener("click", () => {
  window.AndroidBridge?.openUsageAccessSettings();
});
document.getElementById("perm-a11y-btn").addEventListener("click", () => {
  window.AndroidBridge?.openAccessibilitySettings();
});
document.getElementById("grant-next-btn").addEventListener("click", () => {
  window.AndroidBridge?.grantNextPermission();
});
document.getElementById("open-appinfo-btn").addEventListener("click", () => {
  window.AndroidBridge?.openAppInfoSettings();
});

// Hold 3s close button on Dashboard
(() => {
  const btn = document.getElementById("dash-break-close-btn");
  const arc = document.getElementById("dash-ring-arc");
  const hint = document.getElementById("dash-break-hint");
  if (!btn || !arc || !hint) return;
  const circumference = 2 * Math.PI * 20;
  const HOLD_MS = 3000;
  let holdStart = 0;
  let rafId = null;
  let done = false;

  const reset = () => {
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    if (!done) {
      arc.style.strokeDashoffset = String(circumference);
      hint.textContent = "Hold 3s";
    }
  };
  const tick = (now) => {
    const elapsed = now - holdStart;
    const progress = Math.min(1, elapsed / HOLD_MS);
    arc.style.strokeDashoffset = String(circumference * (1 - progress));
    hint.textContent = `${Math.max(1, Math.ceil((HOLD_MS - elapsed) / 1000))}s...`;
    if (progress >= 1 && !done) {
      done = true;
      rafId = null;
      hint.textContent = "Resuming!";
      window.AndroidBridge?.cancelBreakEarly();
      done = false;
      reset();
      loadDashboard();
      return;
    }
    rafId = requestAnimationFrame(tick);
  };
  btn.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    if (rafId || done) return;
    holdStart = performance.now();
    rafId = requestAnimationFrame(tick);
  });
  btn.addEventListener("pointerup", reset);
  btn.addEventListener("pointerleave", reset);
  btn.addEventListener("pointercancel", reset);
})();

// Interactive Dashboard Mascot
(() => {
  const mascot = document.getElementById("mascot-btn");
  const eyesNormal = document.getElementById("mascot-eyes-normal");
  const eyesHappy = document.getElementById("mascot-eyes-happy");
  const heart = document.getElementById("mascot-heart");
  if (!mascot) return;
  let happyTimer = null;
  mascot.addEventListener("click", () => {
    mascot.classList.remove("happy-jump");
    void mascot.offsetWidth;
    mascot.classList.add("happy-jump");
    if (heart) {
      heart.classList.remove("pop");
      void heart.offsetWidth;
      heart.classList.add("pop");
    }
    if (eyesNormal && eyesHappy) {
      eyesNormal.style.display = "none";
      eyesHappy.style.display = "inline";
      clearTimeout(happyTimer);
      happyTimer = setTimeout(() => {
        eyesNormal.style.display = "inline";
        eyesHappy.style.display = "none";
      }, 950);
    }
  });
})();

loadDashboard();
setInterval(loadDashboard, 1000);
