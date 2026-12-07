const DEFAULT_LIMIT_MINUTES = 20;
const MIN_LIMIT_MINUTES = 1;
const MAX_LIMIT_MINUTES = 240;
const DEFAULT_BREAK_MINUTES = 8;
const MIN_BREAK_MINUTES = 1;
const MAX_BREAK_MINUTES = 120;
const DEFAULT_BREAK_DURATION_MINUTES = 2;
const MIN_BREAK_DURATION_MINUTES = 1;
const MAX_BREAK_DURATION_MINUTES = 30;
const BREAK_DURATION_SECONDS = DEFAULT_BREAK_DURATION_MINUTES * 60;
const NATIVE_HOST_NAME = "com.installow.bunny";
const MAX_SEEN_IDS = 1200;
const MAX_RECENT_ITEMS = 40;
const MAX_EVENTS = 40;
const MAX_HISTORY_DAYS = 14;

const closingTabs = new Set();
const countedOpenTabs = new Set();
let lastTickTimestamp = null;
let lastTickTabId = null;
let watchdogTimer = null;
let breakResumeTimer = null;
let breakNativePort = null;
let breakLaunchLock = false;

function getTodayKey(nowMs = Date.now()) {
  // Shift boundary by 1 minute so the daily reset occurs at 12:01 AM local time
  const shifted = new Date(nowMs - 60 * 1000);
  const y = shifted.getFullYear();
  const m = String(shifted.getMonth() + 1).padStart(2, "0");
  const d = String(shifted.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getNext1201ResetTimestamp(nowMs = Date.now()) {
  const now = new Date(nowMs);
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 1, 0, 0);
  if (next.getTime() <= nowMs) {
    next.setDate(next.getDate() + 1);
  }
  return next.getTime();
}

function scheduleDaily1201ResetAlarm() {
  chrome.alarms.create("daily1201Reset", { when: getNext1201ResetTimestamp() });
}

function makeFreshStats(date) {
  return {
    date,
    usedSeconds: 0,
    secondsSinceBreak: 0,
    breaksTaken: 0,
    itemCount: 0,
    reelsCount: 0,
    postsCount: 0,
    opensCount: 0,
    blockedCount: 0,
    igHandle: null,
    seenIds: [],
    recentItems: [],
    events: []
  };
}

function formatClockTime() {
  return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function pushEvent(stats, label, kind = "info") {
  if (!Array.isArray(stats.events)) stats.events = [];
  stats.events.unshift({
    time: formatClockTime(),
    ts: Date.now(),
    label,
    kind
  });
  if (stats.events.length > MAX_EVENTS) {
    stats.events = stats.events.slice(0, MAX_EVENTS);
  }
}

async function archiveDayToHistory(prevStats) {
  if (!prevStats || !prevStats.date) return;
  const res = await chrome.storage.local.get("dailyHistory");
  const history = res.dailyHistory && typeof res.dailyHistory === "object" ? res.dailyHistory : {};
  history[prevStats.date] = {
    date: prevStats.date,
    usedSeconds: prevStats.usedSeconds || 0,
    itemCount: prevStats.itemCount || 0,
    reelsCount: prevStats.reelsCount || 0,
    postsCount: prevStats.postsCount || 0,
    opensCount: prevStats.opensCount || 0,
    blockedCount: prevStats.blockedCount || 0
  };
  const keys = Object.keys(history).sort();
  while (keys.length > MAX_HISTORY_DAYS) {
    const oldest = keys.shift();
    delete history[oldest];
  }
  await chrome.storage.local.set({ dailyHistory: history });
}

async function getStats() {
  const today = getTodayKey();
  const res = await chrome.storage.local.get("dailyStats");
  const stored = res.dailyStats;
  if (!stored || stored.date !== today) {
    if (stored && stored.date) {
      await archiveDayToHistory(stored);
    }
    const fresh = makeFreshStats(today);
    await chrome.storage.local.set({ dailyStats: fresh });
    return fresh;
  }
  if (typeof stored.secondsSinceBreak !== "number") stored.secondsSinceBreak = 0;
  if (typeof stored.breaksTaken !== "number") stored.breaksTaken = 0;
  if (typeof stored.reelsCount !== "number") stored.reelsCount = 0;
  if (typeof stored.postsCount !== "number") stored.postsCount = 0;
  if (typeof stored.opensCount !== "number") stored.opensCount = 0;
  if (typeof stored.blockedCount !== "number") stored.blockedCount = 0;
  if (!Array.isArray(stored.seenIds)) stored.seenIds = [];
  if (!Array.isArray(stored.recentItems)) stored.recentItems = [];
  if (!Array.isArray(stored.events)) stored.events = [];
  return stored;
}

async function saveStats(stats) {
  await chrome.storage.local.set({ dailyStats: stats });
}

function clampLimitMinutes(val) {
  const num = Math.round(Number(val));
  if (!Number.isFinite(num)) return DEFAULT_LIMIT_MINUTES;
  return Math.max(MIN_LIMIT_MINUTES, Math.min(MAX_LIMIT_MINUTES, num));
}

function clampBreakMinutes(val) {
  const num = Math.round(Number(val));
  if (!Number.isFinite(num)) return DEFAULT_BREAK_MINUTES;
  return Math.max(MIN_BREAK_MINUTES, Math.min(MAX_BREAK_MINUTES, num));
}

function clampBreakDurationMinutes(val) {
  const num = Math.round(Number(val));
  if (!Number.isFinite(num)) return DEFAULT_BREAK_DURATION_MINUTES;
  return Math.max(MIN_BREAK_DURATION_MINUTES, Math.min(MAX_BREAK_DURATION_MINUTES, num));
}

async function getDailyLimitMinutes() {
  const res = await chrome.storage.local.get("dailyLimitMinutes");
  if (res.dailyLimitMinutes === undefined || res.dailyLimitMinutes === null) {
    return DEFAULT_LIMIT_MINUTES;
  }
  return clampLimitMinutes(res.dailyLimitMinutes);
}

async function getDailyLimitSeconds() {
  return (await getDailyLimitMinutes()) * 60;
}

async function getBreakSettings() {
  const res = await chrome.storage.local.get(["breakIntervalMinutes", "breakDurationMinutes", "breakEnabled"]);
  const breakIntervalMinutes =
    res.breakIntervalMinutes === undefined || res.breakIntervalMinutes === null
      ? DEFAULT_BREAK_MINUTES
      : clampBreakMinutes(res.breakIntervalMinutes);
  const breakDurationMinutes =
    res.breakDurationMinutes === undefined || res.breakDurationMinutes === null
      ? DEFAULT_BREAK_DURATION_MINUTES
      : clampBreakDurationMinutes(res.breakDurationMinutes);
  const breakEnabled = res.breakEnabled === undefined ? true : Boolean(res.breakEnabled);
  return {
    breakEnabled,
    breakIntervalMinutes,
    breakIntervalSeconds: breakIntervalMinutes * 60,
    breakDurationMinutes,
    breakDurationSeconds: breakDurationMinutes * 60
  };
}

async function getActiveBreakUntil() {
  const res = await chrome.storage.local.get("activeBreakUntil");
  const ts = Number(res.activeBreakUntil || 0);
  if (!Number.isFinite(ts) || ts <= Date.now()) {
    if (res.activeBreakUntil) {
      await chrome.storage.local.remove("activeBreakUntil");
    }
    return 0;
  }
  return ts;
}

function isInstagramUrl(url) {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.hostname === "instagram.com" || parsed.hostname.endsWith(".instagram.com");
  } catch {
    return false;
  }
}

function classifyItemKind(rawId) {
  const lower = String(rawId || "").toLowerCase();
  if (lower.startsWith("reel:") || lower.startsWith("vid:") || lower.startsWith("reel_blob:")) {
    return "reel";
  }
  return "post";
}

async function getAllInstagramTabs() {
  try {
    const tabs = await chrome.tabs.query({ url: "*://*.instagram.com/*" });
    return tabs.filter((t) => isInstagramUrl(t.url));
  } catch {
    return [];
  }
}

async function ensureContentScriptOnTab(tab) {
  if (!tab || !tab.id || !isInstagramUrl(tab.url)) return;
  try {
    const resp = await chrome.tabs.sendMessage(tab.id, { type: "PING_CONTENT" });
    if (resp && resp.alive) return;
  } catch {
    // Content script not injected yet on this existing tab
  }
  try {
    await chrome.scripting.insertCSS({ target: { tabId: tab.id }, files: ["content.css"] });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
  } catch {
    // Ignore restricted/discarded tab injection errors
  }
}

async function closeInstagramTabOnly(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    // Strict guard: never close any tab that is not Instagram
    if (!tab || !isInstagramUrl(tab.url)) {
      return;
    }
    await chrome.tabs.remove(tabId);
  } catch {
    // Tab already closed
  } finally {
    closingTabs.delete(tabId);
  }
}

async function openOrFocusDashboard() {
  const dashboardUrl = chrome.runtime.getURL("dashboard.html");
  const existing = await chrome.tabs.query({ url: dashboardUrl });
  if (existing.length > 0) {
    const target = existing[0];
    await chrome.tabs.update(target.id, { active: true });
    if (target.windowId) {
      await chrome.windows.update(target.windowId, { focused: true }).catch(() => {});
    }
    return target;
  }
  return chrome.tabs.create({ url: dashboardUrl });
}

async function broadcastStats(stats, limitSeconds) {
  const limitSec = typeof limitSeconds === "number" ? limitSeconds : await getDailyLimitSeconds();
  const tabs = await getAllInstagramTabs();
  for (const tab of tabs) {
    chrome.tabs.sendMessage(tab.id, {
      type: "STATS_UPDATED",
      usedSeconds: stats.usedSeconds,
      limitSeconds: limitSec,
      itemCount: stats.itemCount
    }).catch(() => {});
  }
}

async function computeTabTarget(tabId) {
  const tab = await chrome.tabs.get(tabId);
  const win = await chrome.windows.get(tab.windowId);
  const allTabs = await chrome.tabs.query({ windowId: tab.windowId });
  allTabs.sort((a, b) => a.index - b.index);

  const isMax = win.state === "maximized" || win.state === "fullscreen";
  const leftPad = isMax ? 46 : 52;
  const rightPad = 178;
  const stripWidth = Math.max(120, win.width - leftPad - rightPad);

  const pinnedCount = allTabs.filter((t) => t.pinned).length;
  const unpinnedCount = Math.max(1, allTabs.length - pinnedCount);
  const pinnedWidth = 40;
  const remainingForUnpinned = Math.max(80, stripWidth - pinnedCount * pinnedWidth);
  const normalTabWidth = Math.min(240, remainingForUnpinned / unpinnedCount);

  let cursorX = leftPad;
  let targetTabStart = leftPad;
  let targetTabWidth = normalTabWidth;

  for (const t of allTabs) {
    const w = t.pinned ? pinnedWidth : normalTabWidth;
    if (t.id === tab.id) {
      targetTabStart = cursorX;
      targetTabWidth = w;
      break;
    }
    cursorX += w;
  }

  const localCenterX = targetTabStart + targetTabWidth * (tab.pinned ? 0.5 : 0.82);
  const tabX = Math.round((win.left || 0) + localCenterX);
  const tabY = Math.round((win.top || 0) + (isMax ? 18 : 24));
  const tabCenterRatio = Math.max(0.08, Math.min(0.92, localCenterX / Math.max(1, win.width)));

  return {
    tab,
    win,
    tabX,
    tabY,
    tabCenterRatio
  };
}

function launchNativeBunny(payload, onPawTouched, onFallback) {
  let settled = false;
  let port;
  try {
    port = chrome.runtime.connectNative(NATIVE_HOST_NAME);
  } catch (err) {
    onFallback(err?.message || "Native connect failed");
    return;
  }

  const safetyTimer = setTimeout(() => {
    if (!settled) {
      settled = true;
      try { port.disconnect(); } catch {}
      onPawTouched();
    }
  }, 9500);

  port.onMessage.addListener((msg) => {
    if (msg && msg.event === "paw_touched" && !settled) {
      settled = true;
      clearTimeout(safetyTimer);
      onPawTouched();
    }
  });

  port.onDisconnect.addListener(() => {
    const err = chrome.runtime.lastError;
    if (!settled) {
      settled = true;
      clearTimeout(safetyTimer);
      if (err) {
        onFallback(err.message);
      } else {
        onPawTouched();
      }
    }
  });

  try {
    port.postMessage(payload);
  } catch (err) {
    if (!settled) {
      settled = true;
      clearTimeout(safetyTimer);
      onFallback(err?.message || "postMessage failed");
    }
  }
}

async function triggerBunnyClose(tabId, reason = "Daily 20m limit reached") {
  if (closingTabs.has(tabId)) return;

  let target;
  try {
    target = await computeTabTarget(tabId);
  } catch {
    return;
  }

  // Strict check: only ever close an Instagram tab
  if (!target.tab || !isInstagramUrl(target.tab.url)) {
    return;
  }

  closingTabs.add(tabId);

  const stats = await getStats();
  stats.blockedCount += 1;
  pushEvent(stats, `Bunny closed Instagram tab (${reason})`, "block");
  await saveStats(stats);

  chrome.tabs.sendMessage(tabId, {
    type: "FREEZE_AND_MUTE",
    itemCount: stats.itemCount
  }).catch(() => {});

  const hardTimeout = setTimeout(() => {
    closeInstagramTabOnly(tabId);
  }, 10500);

  const runClose = () => {
    clearTimeout(hardTimeout);
    closeInstagramTabOnly(tabId);
  };

  const tabVisibleInActiveWindow = Boolean(target.tab.active && target.win?.focused && target.win?.state !== "minimized");

  launchNativeBunny(
    {
      action: "close_tab_bunny",
      tabX: target.tabX,
      tabY: target.tabY,
      tabTitle: target.tab.title || "Instagram",
      tabIndex: target.tab.index,
      winLeft: target.win.left || 0,
      winTop: target.win.top || 0,
      winWidth: target.win.width || 1280,
      winHeight: target.win.height || 800,
      count: stats.itemCount,
      previewOnly: false
    },
    runClose,
    async () => {
      if (!tabVisibleInActiveWindow) {
        // Focus that specific Instagram tab briefly if in-page fallback must animate on it
        try {
          await chrome.tabs.update(tabId, { active: true });
          if (target.win?.id) {
            await chrome.windows.update(target.win.id, { focused: true }).catch(() => {});
          }
        } catch {}
      }
      chrome.tabs.sendMessage(tabId, {
        type: "START_INPAGE_BUNNY",
        itemCount: stats.itemCount,
        tabCenterRatio: target.tabCenterRatio,
        previewOnly: false
      }).catch(() => {
        runClose();
      });
    }
  );
}

async function triggerBunnyPreview(tabId) {
  let target;
  try {
    target = await computeTabTarget(tabId);
  } catch {
    return { ok: false, error: "Could not inspect active tab" };
  }

  const stats = await getStats();

  return new Promise((resolve) => {
    launchNativeBunny(
      {
        action: "close_tab_bunny",
        tabX: target.tabX,
        tabY: target.tabY,
        tabTitle: target.tab.title || "",
        tabIndex: target.tab.index,
        winLeft: target.win.left || 0,
        winTop: target.win.top || 0,
        winWidth: target.win.width || 1280,
        winHeight: target.win.height || 800,
        count: stats.itemCount,
        previewOnly: true
      },
      () => resolve({ ok: true, mode: "desktop" }),
      () => {
        chrome.tabs.sendMessage(tabId, {
          type: "START_INPAGE_BUNNY",
          itemCount: stats.itemCount,
          tabCenterRatio: target.tabCenterRatio,
          previewOnly: true
        }).then(() => {
          resolve({ ok: true, mode: "inpage" });
        }).catch(() => {
          resolve({ ok: false, mode: "unavailable" });
        });
      }
    );
  });
}

function checkNativeStatus() {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendNativeMessage(
        NATIVE_HOST_NAME,
        { action: "ping" },
        (response) => {
          if (chrome.runtime.lastError || !response) {
            resolve({ connected: false, error: chrome.runtime.lastError?.message || "Not installed" });
          } else {
            resolve({ connected: true, version: response.version || "1.0" });
          }
        }
      );
    } catch (err) {
      resolve({ connected: false, error: err?.message || "Unavailable" });
    }
  });
}

async function endBunnyBreak(cancelledEarly = false) {
  if (breakResumeTimer) {
    clearTimeout(breakResumeTimer);
    breakResumeTimer = null;
  }
  await chrome.storage.local.remove("activeBreakUntil");
  await chrome.alarms.clear("endBreakAlarm").catch(() => {});

  if (breakNativePort) {
    try {
      breakNativePort.postMessage({ action: "stop_break" });
    } catch {}
    try {
      breakNativePort.disconnect();
    } catch {}
    breakNativePort = null;
  }

  lastTickTimestamp = null;
  lastTickTabId = null;

  const stats = await getStats();
  pushEvent(
    stats,
    cancelledEarly ? "Break closed early (3s hold) — Instagram resumed" : "Bunny Break finished — Instagram resumed",
    "info"
  );
  await saveStats(stats);

  const igTabs = await getAllInstagramTabs();
  for (const tab of igTabs) {
    chrome.tabs.sendMessage(tab.id, { type: "RESUME_FROM_BREAK" }).catch(() => {});
  }
}

async function triggerBunnyBreak(durationSeconds = BREAK_DURATION_SECONDS, previewOnly = false) {
  if (!previewOnly) {
    if (breakLaunchLock) return { ok: true, mode: "pending" };
    const existingUntil = await getActiveBreakUntil();
    if (existingUntil > Date.now()) return { ok: true, mode: "already_active" };
    breakLaunchLock = true;
  }

  const stats = await getStats();
  const breakUntilTs = Date.now() + durationSeconds * 1000;

  if (!previewOnly) {
    await chrome.storage.local.set({ activeBreakUntil: breakUntilTs });
    stats.secondsSinceBreak = 0;
    stats.breaksTaken += 1;
    const durMin = Math.max(1, Math.round(durationSeconds / 60));
    pushEvent(stats, `Break time! Instagram paused for ${durMin}m while 4 bunnies play`, "break");
    await saveStats(stats);

    const igTabs = await getAllInstagramTabs();
    for (const tab of igTabs) {
      chrome.tabs.sendMessage(tab.id, {
        type: "PAUSE_FOR_BREAK",
        breakUntilTs,
        durationSeconds,
        itemCount: stats.itemCount,
        hasDesktopWidget: false
      }).catch(() => {});
    }

    if (breakResumeTimer) clearTimeout(breakResumeTimer);
    breakResumeTimer = setTimeout(() => {
      endBunnyBreak(false);
    }, durationSeconds * 1000);

    chrome.alarms.create("endBreakAlarm", { when: breakUntilTs + 300 });
    await chrome.alarms.clear("breakDueAlarm").catch(() => {});
  }

  let winBounds = { left: 0, top: 0, width: 1280, height: 800 };
  try {
    const win = await chrome.windows.getLastFocused();
    if (win) {
      winBounds = {
        left: win.left || 0,
        top: win.top || 0,
        width: win.width || 1280,
        height: win.height || 800
      };
    }
  } catch {}

  const launchInPageFallback = async () => {
    const igTabs = await getAllInstagramTabs();
    let targetTab = igTabs.find((t) => t.active) || igTabs[0];
    if (!targetTab) {
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      targetTab = activeTab;
    }
    if (targetTab?.id) {
      chrome.tabs.sendMessage(targetTab.id, {
        type: "START_INPAGE_BREAK_BUNNY",
        durationSeconds,
        breakUntilTs,
        itemCount: stats.itemCount,
        previewOnly
      }).catch(() => {});
    }
  };

  return new Promise((resolve) => {
    let settled = false;
    let port;
    try {
      port = chrome.runtime.connectNative(NATIVE_HOST_NAME);
      if (!previewOnly) breakNativePort = port;
    } catch {
      port = null;
    }

    if (!port) {
      if (!previewOnly) breakLaunchLock = false;
      launchInPageFallback();
      resolve({ ok: true, mode: "inpage" });
      return;
    }

    port.onMessage.addListener((msg) => {
      if (msg?.event === "break_started" && !settled) {
        settled = true;
        if (!previewOnly) {
          breakLaunchLock = false;
          chrome.tabs.query({ url: "*://*.instagram.com/*" }).then((igTabs) => {
            for (const t of igTabs) {
              chrome.tabs.sendMessage(t.id, {
                type: "PAUSE_FOR_BREAK",
                breakUntilTs,
                durationSeconds,
                itemCount: stats.itemCount,
                hasDesktopWidget: true
              }).catch(() => {});
            }
          }).catch(() => {});
        }
        resolve({ ok: true, mode: "desktop" });
      }
      if (msg?.event === "break_cancelled") {
        endBunnyBreak(true);
        return;
      }
      if (msg?.event === "break_finished" && !previewOnly) {
        endBunnyBreak(false);
      }
    });

    port.onDisconnect.addListener(() => {
      const err = chrome.runtime.lastError;
      if (breakNativePort === port) breakNativePort = null;
      if (!previewOnly) breakLaunchLock = false;
      if (!settled) {
        settled = true;
        if (err) {
          launchInPageFallback();
          resolve({ ok: true, mode: "inpage" });
        } else {
          resolve({ ok: true, mode: "desktop" });
        }
      }
    });

    try {
      port.postMessage({
        action: "break_roam_bunny",
        durationSeconds,
        count: stats.itemCount,
        winLeft: winBounds.left,
        winTop: winBounds.top,
        winWidth: winBounds.width,
        winHeight: winBounds.height,
        previewOnly
      });
      setTimeout(() => {
        if (!settled) {
          settled = true;
          if (!previewOnly) breakLaunchLock = false;
          resolve({ ok: true, mode: "desktop" });
        }
      }, 450);
    } catch {
      if (!previewOnly) breakLaunchLock = false;
      if (!settled) {
        settled = true;
        launchInPageFallback();
        resolve({ ok: true, mode: "inpage" });
      }
    }
  });
}

async function recordActiveTickForTab(tabId) {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  const win = tab ? await chrome.windows.get(tab.windowId).catch(() => null) : null;
  const isCounting = Boolean(tab && isInstagramUrl(tab.url) && tab.active && win && win.state !== "minimized" && (win.focused || tab.audible));
  if (!isCounting) {
    lastTickTimestamp = null;
    lastTickTabId = null;
    return { paused: true };
  }

  const stats = await getStats();
  const limitSeconds = await getDailyLimitSeconds();
  if (stats.usedSeconds >= limitSeconds) {
    await auditAllInstagramTabs("Daily limit reached");
    return {
      usedSeconds: stats.usedSeconds,
      limitSeconds,
      itemCount: stats.itemCount,
      overLimit: true
    };
  }

  const breakUntil = await getActiveBreakUntil();
  if (breakUntil > Date.now()) {
    // Pause active time counting during the 2-minute bunny break
    lastTickTimestamp = null;
    lastTickTabId = null;
    return {
      usedSeconds: stats.usedSeconds,
      limitSeconds,
      itemCount: stats.itemCount,
      overLimit: false,
      onBreak: true,
      breakUntilTs: breakUntil
    };
  }

  const now = Date.now();
  if (lastTickTabId === tabId && lastTickTimestamp !== null && now - lastTickTimestamp < 850) {
    return {
      usedSeconds: stats.usedSeconds,
      limitSeconds,
      itemCount: stats.itemCount,
      overLimit: false
    };
  }

  let deltaSec = 1;
  if (lastTickTabId === tabId && lastTickTimestamp !== null) {
    const rawDelta = Math.round((now - lastTickTimestamp) / 1000);
    deltaSec = Math.max(1, Math.min(3, rawDelta));
  }
  lastTickTimestamp = now;
  lastTickTabId = tabId;

  stats.usedSeconds = Math.min(limitSeconds, stats.usedSeconds + deltaSec);
  const breakCfg = await getBreakSettings();
  if (breakCfg.breakEnabled) {
    stats.secondsSinceBreak += deltaSec;
  }
  await saveStats(stats);

  const overLimit = stats.usedSeconds >= limitSeconds;
  if (overLimit) {
    await auditAllInstagramTabs("Daily limit reached");
    return {
      usedSeconds: stats.usedSeconds,
      limitSeconds,
      itemCount: stats.itemCount,
      overLimit: true
    };
  }

  if (breakCfg.breakEnabled && stats.secondsSinceBreak >= breakCfg.breakIntervalSeconds) {
    await triggerBunnyBreak(breakCfg.breakDurationSeconds, false);
    const activeUntil = await getActiveBreakUntil();
    return {
      usedSeconds: stats.usedSeconds,
      limitSeconds,
      itemCount: stats.itemCount,
      overLimit: false,
      onBreak: true,
      breakUntilTs: activeUntil
    };
  }

  if (breakCfg.breakEnabled) {
    const remSec = Math.max(1, breakCfg.breakIntervalSeconds - stats.secondsSinceBreak);
    chrome.alarms.create("breakDueAlarm", { when: Date.now() + remSec * 1000 + 250 });
  }

  return {
    usedSeconds: stats.usedSeconds,
    limitSeconds,
    itemCount: stats.itemCount,
    overLimit: false
  };
}

async function auditAllInstagramTabs(closeReason = "Blocked after daily limit") {
  const igTabs = await getAllInstagramTabs();
  const stats = await getStats();
  const limitSeconds = await getDailyLimitSeconds();
  const breakCfg = await getBreakSettings();
  const breakUntil = await getActiveBreakUntil();
  let statsModified = false;

  for (const tab of igTabs) {
    if (!countedOpenTabs.has(tab.id)) {
      countedOpenTabs.add(tab.id);
      stats.opensCount += 1;
      pushEvent(stats, "Detected Instagram tab open", "open");
      statsModified = true;
    }
    await ensureContentScriptOnTab(tab);
    if (stats.usedSeconds >= limitSeconds) {
      triggerBunnyClose(tab.id, closeReason);
    } else if (breakUntil > Date.now()) {
      chrome.tabs.sendMessage(tab.id, {
        type: "PAUSE_FOR_BREAK",
        breakUntilTs: breakUntil,
        durationSeconds: Math.ceil((breakUntil - Date.now()) / 1000),
        itemCount: stats.itemCount,
        hasDesktopWidget: Boolean(breakNativePort)
      }).catch(() => {});
    }
  }

  if (igTabs.length > 0 && stats.usedSeconds < limitSeconds && breakUntil <= Date.now()) {
    if (breakCfg.breakEnabled && stats.secondsSinceBreak >= breakCfg.breakIntervalSeconds) {
      await triggerBunnyBreak(breakCfg.breakDurationSeconds, false);
    }
  }

  if (statsModified) {
    await saveStats(stats);
  }

  if (igTabs.length > 0) {
    startWatchdog();
  } else {
    stopWatchdog();
  }
}

function startWatchdog() {
  if (watchdogTimer !== null) return;
  watchdogTimer = setInterval(async () => {
    const igTabs = await getAllInstagramTabs();
    if (igTabs.length === 0) {
      stopWatchdog();
      return;
    }
    for (const tab of igTabs) {
      if (tab.active) {
        const win = await chrome.windows.get(tab.windowId).catch(() => null);
        if (win && win.state !== "minimized" && (win.focused || tab.audible)) {
          await recordActiveTickForTab(tab.id);
          break;
        }
      }
    }
  }, 1000);
}

function stopWatchdog() {
  if (watchdogTimer !== null) {
    clearInterval(watchdogTimer);
    watchdogTimer = null;
  }
}

chrome.runtime.onInstalled.addListener(async (details) => {
  await auditAllInstagramTabs();
  if (details.reason === "install" || details.reason === "update") {
    openOrFocusDashboard().catch(() => {});
  }
});

chrome.runtime.onStartup.addListener(async () => {
  await auditAllInstagramTabs();
});

chrome.tabs.onRemoved.addListener((tabId) => {
  countedOpenTabs.delete(tabId);
  closingTabs.delete(tabId);
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  const url = changeInfo.url || tab.url;
  if (!isInstagramUrl(url)) return;

  const stats = await getStats();
  const limitSeconds = await getDailyLimitSeconds();
  if (!countedOpenTabs.has(tabId)) {
    countedOpenTabs.add(tabId);
    stats.opensCount += 1;
    pushEvent(stats, "Opened Instagram", "open");
    await saveStats(stats);
  }

  startWatchdog();
  await ensureContentScriptOnTab(tab);

  if (stats.usedSeconds >= limitSeconds) {
    triggerBunnyClose(tabId, "Blocked reopen after daily limit");
  } else {
    const breakUntil = await getActiveBreakUntil();
    const breakCfg = await getBreakSettings();
    if (breakUntil > Date.now()) {
      chrome.tabs.sendMessage(tabId, {
        type: "PAUSE_FOR_BREAK",
        breakUntilTs: breakUntil,
        durationSeconds: Math.ceil((breakUntil - Date.now()) / 1000),
        itemCount: stats.itemCount,
        hasDesktopWidget: Boolean(breakNativePort)
      }).catch(() => {});
    } else if (breakCfg.breakEnabled && stats.secondsSinceBreak >= breakCfg.breakIntervalSeconds) {
      await triggerBunnyBreak(breakCfg.breakDurationSeconds, false);
    }
  }
});

chrome.tabs.onActivated.addListener(async (activeInfo) => {
  lastTickTimestamp = null;
  lastTickTabId = null;
  try {
    const tab = await chrome.tabs.get(activeInfo.tabId);
    if (isInstagramUrl(tab.url)) {
      startWatchdog();
      await ensureContentScriptOnTab(tab);
      const stats = await getStats();
      const limitSeconds = await getDailyLimitSeconds();
      if (stats.usedSeconds >= limitSeconds) {
        triggerBunnyClose(tab.id, "Blocked after daily limit");
      } else {
        const breakUntil = await getActiveBreakUntil();
        const breakCfg = await getBreakSettings();
        if (breakUntil > Date.now()) {
          chrome.tabs.sendMessage(tab.id, {
            type: "PAUSE_FOR_BREAK",
            breakUntilTs: breakUntil,
            durationSeconds: Math.ceil((breakUntil - Date.now()) / 1000),
            itemCount: stats.itemCount,
            hasDesktopWidget: Boolean(breakNativePort)
          }).catch(() => {});
        } else if (breakCfg.breakEnabled && stats.secondsSinceBreak >= breakCfg.breakIntervalSeconds) {
          await triggerBunnyBreak(breakCfg.breakDurationSeconds, false);
        }
      }
    }
  } catch {
    // Ignore
  }
});

chrome.windows.onFocusChanged.addListener((windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) {
    lastTickTimestamp = null;
    lastTickTabId = null;
  }
});

chrome.alarms.create("dailyMidnightCheck", { periodInMinutes: 1 });
scheduleDaily1201ResetAlarm();
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === "daily1201Reset") {
    const stats = await getStats();
    pushEvent(stats, "Daily usage reset at 12:01 AM", "info");
    await saveStats(stats);
    await broadcastStats(stats);
    await auditAllInstagramTabs();
    scheduleDaily1201ResetAlarm();
  } else if (alarm.name === "dailyMidnightCheck" || alarm.name === "breakDueAlarm") {
    const stats = await getStats();
    await broadcastStats(stats);
    await auditAllInstagramTabs();
  } else if (alarm.name === "endBreakAlarm") {
    const until = await getActiveBreakUntil();
    if (until <= Date.now()) {
      await endBunnyBreak(false);
    }
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (!msg || !msg.type) return;

    if (msg.type === "INIT_TAB") {
      const stats = await getStats();
      const limitSeconds = await getDailyLimitSeconds();
      const breakUntil = await getActiveBreakUntil();
      if (sender.tab?.id && isInstagramUrl(sender.tab.url) && !countedOpenTabs.has(sender.tab.id)) {
        countedOpenTabs.add(sender.tab.id);
        stats.opensCount += 1;
        pushEvent(stats, "Opened Instagram", "open");
        await saveStats(stats);
      }
      startWatchdog();
      const overLimit = stats.usedSeconds >= limitSeconds;
      if (overLimit && sender.tab?.id) {
        triggerBunnyClose(sender.tab.id, "Blocked reopen after daily limit");
      } else if (breakUntil <= Date.now()) {
        const breakCfg = await getBreakSettings();
        if (breakCfg.breakEnabled && stats.secondsSinceBreak >= breakCfg.breakIntervalSeconds) {
          await triggerBunnyBreak(breakCfg.breakDurationSeconds, false);
        }
      }
      const latestBreakUntil = await getActiveBreakUntil();
      sendResponse({
        usedSeconds: stats.usedSeconds,
        limitSeconds,
        itemCount: stats.itemCount,
        overLimit,
        onBreak: latestBreakUntil > Date.now(),
        breakUntilTs: latestBreakUntil,
        hasDesktopWidget: Boolean(breakNativePort)
      });
      return;
    }

    if (msg.type === "SET_PROFILE_HANDLE") {
      const handle = String(msg.handle || "").trim();
      if (handle) {
        const stats = await getStats();
        if (stats.igHandle !== handle) {
          stats.igHandle = handle;
          await saveStats(stats);
        }
      }
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === "HEARTBEAT") {
      const tabId = sender.tab?.id;
      if (!tabId) {
        sendResponse({ ok: false });
        return;
      }
      const resp = await recordActiveTickForTab(tabId);
      sendResponse(resp);
      return;
    }

    if (msg.type === "RECORD_ITEMS") {
      const incoming = Array.isArray(msg.ids) ? msg.ids : [];
      if (incoming.length === 0) {
        sendResponse({ ok: true });
        return;
      }

      const stats = await getStats();
      const seenSet = new Set(stats.seenIds);
      let added = 0;

      for (const rawId of incoming) {
        const key = String(rawId || "").trim();
        if (!key || seenSet.has(key)) continue;
        seenSet.add(key);
        stats.seenIds.push(key);
        const kind = classifyItemKind(key);
        if (kind === "reel") {
          stats.reelsCount += 1;
        } else {
          stats.postsCount += 1;
        }
        stats.recentItems.unshift({
          id: key,
          kind,
          time: formatClockTime(),
          ts: Date.now()
        });
        added += 1;
      }

      if (added > 0) {
        if (stats.seenIds.length > MAX_SEEN_IDS) {
          stats.seenIds = stats.seenIds.slice(-MAX_SEEN_IDS);
        }
        if (stats.recentItems.length > MAX_RECENT_ITEMS) {
          stats.recentItems = stats.recentItems.slice(0, MAX_RECENT_ITEMS);
        }
        stats.itemCount += added;
        await saveStats(stats);
        await broadcastStats(stats);
      }

      sendResponse({ itemCount: stats.itemCount });
      return;
    }

    if (msg.type === "CLOSE_THIS_TAB") {
      if (sender.tab?.id) {
        await closeInstagramTabOnly(sender.tab.id);
      }
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === "GET_POPUP_STATE") {
      const stats = await getStats();
      const limitSeconds = await getDailyLimitSeconds();
      const breakCfg = await getBreakSettings();
      const breakUntil = await getActiveBreakUntil();
      const nativeStatus = await checkNativeStatus();
      const openTabs = await getAllInstagramTabs();
      sendResponse({
        usedSeconds: stats.usedSeconds,
        limitSeconds,
        limitMinutes: Math.round(limitSeconds / 60),
        breakEnabled: breakCfg.breakEnabled,
        breakIntervalMinutes: breakCfg.breakIntervalMinutes,
        breakDurationMinutes: breakCfg.breakDurationMinutes,
        secondsSinceBreak: stats.secondsSinceBreak || 0,
        onBreak: breakUntil > Date.now(),
        breakUntilTs: breakUntil,
        itemCount: stats.itemCount,
        reelsCount: stats.reelsCount,
        postsCount: stats.postsCount,
        openTabsCount: openTabs.length,
        overLimit: stats.usedSeconds >= limitSeconds,
        nativeStatus
      });
      return;
    }

    if (msg.type === "GET_DASHBOARD_STATE") {
      const stats = await getStats();
      const limitSeconds = await getDailyLimitSeconds();
      const breakCfg = await getBreakSettings();
      const breakUntil = await getActiveBreakUntil();
      const nativeStatus = await checkNativeStatus();
      const histRes = await chrome.storage.local.get("dailyHistory");
      const history = histRes.dailyHistory && typeof histRes.dailyHistory === "object" ? histRes.dailyHistory : {};
      const igTabs = await getAllInstagramTabs();
      const openInstagramTabs = igTabs.map((t) => ({
        id: t.id,
        index: t.index,
        title: t.title || "Instagram",
        url: t.url || "https://www.instagram.com/",
        active: Boolean(t.active)
      }));
      sendResponse({
        stats,
        limitSeconds,
        limitMinutes: Math.round(limitSeconds / 60),
        breakEnabled: breakCfg.breakEnabled,
        breakIntervalMinutes: breakCfg.breakIntervalMinutes,
        breakIntervalSeconds: breakCfg.breakIntervalSeconds,
        breakDurationMinutes: breakCfg.breakDurationMinutes,
        breakDurationSeconds: breakCfg.breakDurationSeconds,
        onBreak: breakUntil > Date.now(),
        breakUntilTs: breakUntil,
        overLimit: stats.usedSeconds >= limitSeconds,
        nativeStatus,
        history,
        openInstagramTabs
      });
      return;
    }

    if (msg.type === "SET_BREAK_SETTINGS") {
      const updates = {};
      if (msg.breakIntervalMinutes !== undefined) {
        updates.breakIntervalMinutes = clampBreakMinutes(msg.breakIntervalMinutes);
      }
      if (msg.breakDurationMinutes !== undefined) {
        updates.breakDurationMinutes = clampBreakDurationMinutes(msg.breakDurationMinutes);
      }
      if (msg.breakEnabled !== undefined) {
        updates.breakEnabled = Boolean(msg.breakEnabled);
      }
      await chrome.storage.local.set(updates);
      const breakCfg = await getBreakSettings();
      const stats = await getStats();
      pushEvent(
        stats,
        breakCfg.breakEnabled
          ? `Break schedule set: ${breakCfg.breakDurationMinutes}m break every ${breakCfg.breakIntervalMinutes}m`
          : "Bunny break schedule paused",
        "info"
      );
      await saveStats(stats);
      if (!breakCfg.breakEnabled) {
        const activeUntil = await getActiveBreakUntil();
        if (activeUntil > Date.now()) {
          await endBunnyBreak(true);
        }
      } else {
        await auditAllInstagramTabs();
      }
      sendResponse({ ok: true, ...breakCfg });
      return;
    }

    if (msg.type === "START_BREAK_NOW") {
      const breakCfg = await getBreakSettings();
      const result = await triggerBunnyBreak(breakCfg.breakDurationSeconds, false);
      sendResponse(result);
      return;
    }

    if (msg.type === "PREVIEW_BREAK_BUNNY") {
      const duration = Math.max(10, Math.min(120, Math.round(Number(msg.durationSeconds) || 25)));
      const result = await triggerBunnyBreak(duration, true);
      sendResponse(result);
      return;
    }

    if (msg.type === "CANCEL_BREAK_EARLY") {
      await endBunnyBreak(true);
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === "SET_DAILY_LIMIT") {
      const minutes = clampLimitMinutes(msg.minutes);
      const limitSeconds = minutes * 60;
      await chrome.storage.local.set({ dailyLimitMinutes: minutes });
      const stats = await getStats();
      pushEvent(stats, `Updated daily limit to ${minutes} min`, "info");
      await saveStats(stats);
      await broadcastStats(stats, limitSeconds);
      await auditAllInstagramTabs("Updated daily limit reached");
      sendResponse({ ok: true, limitMinutes: minutes, limitSeconds });
      return;
    }

    if (msg.type === "OPEN_DASHBOARD") {
      await openOrFocusDashboard();
      sendResponse({ ok: true });
      return;
    }

    if (msg.type === "PREVIEW_BUNNY") {
      const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!activeTab) {
        sendResponse({ ok: false, error: "No active tab" });
        return;
      }
      const result = await triggerBunnyPreview(activeTab.id);
      sendResponse(result);
      return;
    }
  })();

  return true;
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name === "ig-watcher") {
    startWatchdog();
    port.onDisconnect.addListener(() => {
      // Service worker will naturally stop watchdog if no IG tabs remain
    });
  }
});

// Scan immediately whenever the service worker wakes up
auditAllInstagramTabs();
