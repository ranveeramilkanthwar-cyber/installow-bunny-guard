const RING_CIRCUMFERENCE = 2 * Math.PI * 58; // 364.42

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
  if (parts.length >= 2) {
    return parts.slice(1).join(":");
  }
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
    nativeStatus,
    history,
    openInstagramTabs
  } = data;
  const minsLimit = limitMinutes || Math.round((limitSeconds || 1200) / 60);
  const breakMins = breakIntervalMinutes || 8;
  const breakDurMins = breakDurationMinutes || 2;

  document.getElementById("today-date").textContent = new Date().toLocaleDateString([], {
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric"
  });

  document.getElementById("account-pill").textContent = stats.igHandle || "Instagram Web";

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

  // Native status
  const dot = document.getElementById("native-dot");
  const nativeText = document.getElementById("native-text");
  if (nativeStatus?.connected) {
    dot.className = "dot ok";
    nativeText.textContent = "Desktop Bunny Overlay: Connected";
  } else {
    dot.className = "dot warn";
    nativeText.textContent = "In-Page Bunny Mode (run setup.bat for desktop overlay)";
  }

  // KPI cards with pop transition on change
  const updateKpi = (id, text) => {
    const el = document.getElementById(id);
    if (!el) return;
    if (el.textContent !== text && el.dataset.ready === "1") {
      el.classList.remove("pop");
      void el.offsetWidth;
      el.classList.add("pop");
    }
    el.dataset.ready = "1";
    el.textContent = text;
  };
  updateKpi("total-items", String(stats.itemCount || 0));
  updateKpi("reels-count", String(stats.reelsCount || 0));
  updateKpi("posts-count", String(stats.postsCount || 0));
  updateKpi("opens-blocks", `${stats.opensCount || 0} / ${stats.blockedCount || 0}`);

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
    fill.title = `${day.key}: ${formatMMSS(sec)} • ${entry?.itemCount || 0} reels/posts`;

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

  // Live Watched Instagram Tabs
  const tabsEl = document.getElementById("watched-tabs-list");
  const tabsSub = document.getElementById("watched-tabs-sub");
  if (tabsEl) {
    tabsEl.innerHTML = "";
    const tabs = Array.isArray(openInstagramTabs) ? openInstagramTabs : [];
    if (tabsSub) {
      tabsSub.textContent = tabs.length === 0
        ? "No Instagram tab open right now"
        : `Watching ${tabs.length} Instagram tab${tabs.length > 1 ? "s" : ""}`;
    }
    if (tabs.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = "Open Instagram in any tab and Bunny Guard will detect and watch it automatically.";
      tabsEl.appendChild(empty);
    } else {
      for (const t of tabs) {
        const chip = document.createElement("div");
        chip.className = "recent-chip";

        const tag = document.createElement("span");
        tag.className = `tag ${t.active ? "reel" : "post"}`;
        tag.textContent = t.active ? "Active" : `Tab #${t.index + 1}`;

        const titleSpan = document.createElement("span");
        titleSpan.className = "recent-id";
        titleSpan.textContent = t.title || "Instagram";
        titleSpan.title = t.url || "";

        chip.appendChild(tag);
        chip.appendChild(titleSpan);
        tabsEl.appendChild(chip);
      }
    }
  }

  // Recently watched reels & posts
  const recentEl = document.getElementById("recent-items");
  recentEl.innerHTML = "";
  const recent = Array.isArray(stats.recentItems) ? stats.recentItems : [];
  if (recent.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "Watch reels or scroll posts on Instagram and they will appear here.";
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
      idSpan.title = item.id;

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

function loadDashboard() {
  chrome.runtime.sendMessage({ type: "GET_DASHBOARD_STATE" }, (res) => {
    if (chrome.runtime.lastError || !res) return;
    renderDashboard(res);
  });
}

function saveLimitMinutes(rawVal) {
  const feedback = document.getElementById("limit-feedback");
  const parsed = Math.max(1, Math.min(240, Math.round(Number(rawVal) || 20)));
  chrome.runtime.sendMessage({ type: "SET_DAILY_LIMIT", minutes: parsed }, (res) => {
    if (res?.ok) {
      document.getElementById("limit-input").value = String(res.limitMinutes);
      if (feedback) {
        feedback.textContent = `Saved (${res.limitMinutes}m/day)`;
        setTimeout(() => {
          if (feedback.textContent.startsWith("Saved")) feedback.textContent = "";
        }, 2200);
      }
      loadDashboard();
    }
  });
}

document.getElementById("save-limit-btn").addEventListener("click", () => {
  saveLimitMinutes(document.getElementById("limit-input").value);
});

document.getElementById("limit-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    saveLimitMinutes(e.currentTarget.value);
  }
});

document.querySelectorAll(".preset-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    saveLimitMinutes(btn.dataset.mins);
  });
});

document.getElementById("open-insta-btn").addEventListener("click", () => {
  chrome.tabs.create({ url: "https://www.instagram.com/" });
});

document.getElementById("preview-bunny-btn").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "PREVIEW_BUNNY" });
});

function saveBreakSettings(minutesVal, durationVal, enabledVal) {
  const feedback = document.getElementById("break-feedback");
  const payload = {};
  if (minutesVal !== undefined) {
    payload.breakIntervalMinutes = Math.max(1, Math.min(120, Math.round(Number(minutesVal) || 8)));
  }
  if (durationVal !== undefined) {
    payload.breakDurationMinutes = Math.max(1, Math.min(30, Math.round(Number(durationVal) || 2)));
  }
  if (enabledVal !== undefined) {
    payload.breakEnabled = Boolean(enabledVal);
  }
  chrome.runtime.sendMessage({ type: "SET_BREAK_SETTINGS", ...payload }, (res) => {
    if (res?.ok) {
      document.getElementById("break-input").value = String(res.breakIntervalMinutes);
      const durEl = document.getElementById("break-duration-input");
      if (durEl) durEl.value = String(res.breakDurationMinutes || 2);
      document.getElementById("break-enabled").checked = Boolean(res.breakEnabled);
      if (feedback) {
        feedback.textContent = res.breakEnabled
          ? `Saved (${res.breakDurationMinutes}m every ${res.breakIntervalMinutes}m)`
          : "Break paused";
        setTimeout(() => {
          if (feedback.textContent) feedback.textContent = "";
        }, 2400);
      }
      loadDashboard();
    }
  });
}

document.getElementById("save-break-btn").addEventListener("click", () => {
  saveBreakSettings(
    document.getElementById("break-input").value,
    document.getElementById("break-duration-input").value,
    document.getElementById("break-enabled").checked
  );
});

document.getElementById("break-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    saveBreakSettings(e.currentTarget.value, document.getElementById("break-duration-input").value, document.getElementById("break-enabled").checked);
  }
});

document.getElementById("break-duration-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    saveBreakSettings(document.getElementById("break-input").value, e.currentTarget.value, document.getElementById("break-enabled").checked);
  }
});

document.getElementById("break-enabled").addEventListener("change", (e) => {
  saveBreakSettings(undefined, undefined, e.currentTarget.checked);
});

document.querySelectorAll(".break-preset-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    saveBreakSettings(btn.dataset.bmins, undefined, true);
  });
});

document.querySelectorAll(".break-dur-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    saveBreakSettings(undefined, btn.dataset.dmins, true);
  });
});

document.getElementById("preview-break-btn").addEventListener("click", () => {
  const fb = document.getElementById("break-feedback");
  if (fb) fb.textContent = "4 bunnies playing (25s preview)...";
  chrome.runtime.sendMessage({ type: "PREVIEW_BREAK_BUNNY", durationSeconds: 25 }, () => {
    setTimeout(() => {
      if (fb && fb.textContent.includes("preview")) fb.textContent = "";
    }, 3000);
  });
});

document.getElementById("start-break-now-btn").addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "START_BREAK_NOW" }, () => {
    loadDashboard();
  });
});

// Left-center 3-second hold cross button on Dashboard to close active break early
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
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (!done) {
      btn.classList.remove("holding");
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
      chrome.runtime.sendMessage({ type: "CANCEL_BREAK_EARLY" }, () => {
        done = false;
        reset();
        loadDashboard();
      });
      return;
    }
    rafId = requestAnimationFrame(tick);
  };

  btn.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    if (rafId || done) return;
    holdStart = performance.now();
    btn.classList.add("holding");
    rafId = requestAnimationFrame(tick);
  });
  btn.addEventListener("pointerup", reset);
  btn.addEventListener("pointerleave", reset);
  btn.addEventListener("pointercancel", reset);
})();

// Interactive Dashboard Mascot: click or pet to see happy eyes, jump, and floating heart!
(() => {
  const mascot = document.getElementById("mascot-btn");
  const eyesNormal = document.getElementById("mascot-eyes-normal");
  const eyesHappy = document.getElementById("mascot-eyes-happy");
  const heart = document.getElementById("mascot-heart");
  if (!mascot) return;

  let happyTimer = null;
  const triggerMascotLove = () => {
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
  };

  mascot.addEventListener("click", triggerMascotLove);
  mascot.addEventListener("mouseenter", triggerMascotLove);
})();

chrome.storage.onChanged.addListener((changes, area) => {
  if (
    area === "local" &&
    (changes.dailyStats ||
      changes.dailyHistory ||
      changes.dailyLimitMinutes ||
      changes.breakIntervalMinutes ||
      changes.breakDurationMinutes ||
      changes.breakEnabled ||
      changes.activeBreakUntil)
  ) {
    loadDashboard();
  }
});

loadDashboard();
setInterval(loadDashboard, 1000);
