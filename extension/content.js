(() => {
  if (window.__installowInjected) return;
  window.__installowInjected = true;

  let currentCount = 0;
  let isOverLimit = false;
  let isOnBreak = false;
  let breakCountdownTimer = null;
  let breakBunnyStopRequested = false;
  let bunnyActive = false;
  let badgeEl = null;
  let pendingBatch = new Set();
  const seenLocal = new Set();
  const articleTimers = new WeakMap();
  let articleObserver = null;
  let videoObserver = null;
  let batchTimer = null;
  let scanDebounceTimer = null;
  let lastKnownHref = window.location.href;

  function safeSendMessage(payload) {
    return new Promise((resolve) => {
      try {
        if (!chrome?.runtime?.id) {
          resolve(null);
          return;
        }
        chrome.runtime.sendMessage(payload, (resp) => {
          if (chrome.runtime.lastError) {
            resolve(null);
          } else {
            resolve(resp);
          }
        });
      } catch {
        resolve(null);
      }
    });
  }

  // --- 1. Small Number Badge on Top of Instagram Logo ---
  function findInstagramLogoRect() {
    const candidates = [
      'svg[aria-label="Instagram"]',
      'a[href="/"] svg[aria-label]',
      'header svg[aria-label="Instagram"]',
      'nav a[href="/"] svg',
      'a[href="/"]'
    ];
    for (const sel of candidates) {
      const nodes = document.querySelectorAll(sel);
      for (const el of nodes) {
        const style = window.getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
          continue;
        }
        const rect = el.getBoundingClientRect();
        if (rect.width >= 16 && rect.height >= 16 && rect.top >= 0 && rect.left >= 0 && rect.top < 220) {
          return rect;
        }
      }
    }
    return null;
  }

  function ensureLogoBadge() {
    if (!document.documentElement) return null;
    if (!badgeEl) {
      badgeEl = document.createElement("div");
      badgeEl.id = "installow-logo-badge";
      badgeEl.textContent = String(currentCount);
      document.documentElement.appendChild(badgeEl);
    }
    return badgeEl;
  }

  function updateLogoBadgePosition() {
    const badge = ensureLogoBadge();
    if (!badge) return;
    const prevTxt = badge.textContent;
    const nextTxt = String(currentCount);
    badge.textContent = nextTxt;
    if (prevTxt !== nextTxt) {
      badge.classList.add("bump");
      setTimeout(() => badge.classList.remove("bump"), 220);
    }
    const rect = findInstagramLogoRect();
    if (rect) {
      // Position small number right on top of the Instagram logo
      const x = Math.round(rect.left + rect.width * 0.85);
      const y = Math.round(Math.max(9, rect.top + 1));
      badge.style.left = `${x}px`;
      badge.style.top = `${y}px`;
      badge.classList.add("visible");
    } else {
      badge.classList.remove("visible");
    }
  }

  // --- 2. Reels & Posts Background Counter ---
  function flushBatch() {
    if (pendingBatch.size === 0) return;
    const ids = Array.from(pendingBatch);
    pendingBatch.clear();
    safeSendMessage({ type: "RECORD_ITEMS", ids }).then((resp) => {
      if (resp && typeof resp.itemCount === "number") {
        currentCount = resp.itemCount;
        updateLogoBadgePosition();
      }
    });
  }

  function recordItem(rawId) {
    if (!rawId || isOverLimit || isOnBreak) return;
    const id = String(rawId).trim();
    if (!id || seenLocal.has(id)) return;
    seenLocal.add(id);
    pendingBatch.add(id);
    clearTimeout(batchTimer);
    batchTimer = setTimeout(flushBatch, 300);
  }

  function extractShortcodeFromHref(href) {
    if (!href) return null;
    const m = String(href).match(/\/(p|reel|reels)\/([A-Za-z0-9_-]+)/);
    return m ? `${m[1] === "reels" ? "reel" : m[1]}:${m[2]}` : null;
  }

  function simpleHash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  function findReelSlideContainer(video) {
    // Walk up up to 8 levels to reach the full reel/post card instead of a tiny <video> wrapper div
    let cur = video.parentElement;
    let best = cur;
    for (let depth = 0; depth < 8 && cur && cur !== document.body && cur !== document.documentElement; depth++) {
      if (cur.tagName === "ARTICLE" || cur.getAttribute("role") === "dialog" || cur.getAttribute("role") === "article") {
        return cur;
      }
      if (cur.querySelector('a[href*="/reel/"], a[href*="/reels/"], a[href*="/p/"], time[datetime]')) {
        return cur;
      }
      const hasAuthor = cur.querySelector('a[href^="/"]');
      const hasButtons = cur.querySelectorAll("svg").length >= 2;
      if (hasAuthor && hasButtons) {
        best = cur;
      }
      if (cur.tagName === "SECTION" || cur.tagName === "MAIN") {
        break;
      }
      cur = cur.parentElement;
    }
    return best || video.parentElement;
  }

  function extractArticleId(article) {
    const links = article.querySelectorAll('a[href*="/reel/"], a[href*="/reels/"], a[href*="/p/"]');
    for (const a of links) {
      const id = extractShortcodeFromHref(a.getAttribute("href"));
      if (id) return id;
    }

    const hasVideo = Boolean(article.querySelector("video"));
    const timeEl = article.querySelector("time[datetime]");
    const authorLink = article.querySelector('header a[href^="/"], a[role="link"][href^="/"], a[href^="/"]');
    if (timeEl || authorLink) {
      const signature = `${authorLink?.getAttribute("href") || ""}|${timeEl?.getAttribute("datetime") || ""}`;
      if (signature.length > 2) {
        return `${hasVideo ? "reel" : "post"}:${simpleHash(signature)}`;
      }
    }

    const mediaList = article.querySelectorAll("img[src], video[src], video[poster]");
    for (const media of mediaList) {
      const rect = media.getBoundingClientRect();
      if (rect.width > 0 && rect.width < 120) continue; // skip small profile avatars
      const src = media.getAttribute("poster") || media.getAttribute("src") || media.currentSrc || "";
      if (src) {
        return `${media.tagName === "VIDEO" ? "reel" : "post"}:${simpleHash(src.slice(0, 160))}`;
      }
    }
    return null;
  }

  function extractVideoId(video) {
    const parentArticle = video.closest('article, [role="article"], [role="dialog"]');
    if (parentArticle) {
      return extractArticleId(parentArticle);
    }

    const pathId = extractShortcodeFromHref(window.location.pathname);
    if (pathId) return pathId;

    const container = findReelSlideContainer(video);
    if (container) {
      const link = container.querySelector('a[href*="/reel/"], a[href*="/reels/"], a[href*="/p/"]');
      const linkId = extractShortcodeFromHref(link?.getAttribute("href"));
      if (linkId) return linkId;
    }

    const poster = video.getAttribute("poster") || "";
    const src = video.currentSrc || video.getAttribute("src") || "";
    const key = poster || src;
    if (key && !key.startsWith("blob:")) {
      return `reel:${simpleHash(key.slice(0, 160))}`;
    }

    const author = container?.querySelector('a[href^="/"]')?.getAttribute("href") || "";
    const textSnippet = (container?.innerText || "").replace(/\s+/g, " ").trim().slice(0, 100);
    const dur = Number.isFinite(video.duration) && video.duration > 0 ? Math.round(video.duration * 10) : 0;
    const rawSig = `${key}|${author}|${textSnippet}|${dur}`;
    if (rawSig.replace(/\|/g, "").length > 3) {
      return `reel:${simpleHash(rawSig)}`;
    }
    return null;
  }

  function isElementVisiblyCentered(el) {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 120 || r.height < 120) return false;
    const vh = window.innerHeight || 800;
    const visibleTop = Math.max(0, r.top);
    const visibleBottom = Math.min(vh, r.bottom);
    const visibleH = visibleBottom - visibleTop;
    return visibleH >= Math.min(280, vh * 0.36, r.height * 0.45);
  }

  function scanVisibleMediaNow() {
    if (isOverLimit || isOnBreak) return;
    checkCurrentRoute();
    document.querySelectorAll('article, [role="article"], [role="dialog"]').forEach((card) => {
      if (isElementVisiblyCentered(card)) {
        const id = extractArticleId(card);
        if (id) recordItem(id);
      }
    });
    document.querySelectorAll("video").forEach((vid) => {
      if (isElementVisiblyCentered(vid)) {
        const id = extractVideoId(vid);
        if (id) recordItem(id);
      }
    });
  }

  function setupObservers() {
    if (!document.body) return;

    if (!articleObserver) {
      articleObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            const el = entry.target;
            const visibleEnough =
              entry.isIntersecting &&
              (entry.intersectionRatio >= 0.35 ||
                entry.intersectionRect.height >= Math.min(300, (window.innerHeight || 800) * 0.4));

            if (visibleEnough) {
              if (!articleTimers.has(el)) {
                const t = setTimeout(() => {
                  articleTimers.delete(el);
                  if (!el.isConnected) return;
                  const id = extractArticleId(el);
                  if (id) recordItem(id);
                }, 450);
                articleTimers.set(el, t);
              }
            } else {
              const t = articleTimers.get(el);
              if (t) {
                clearTimeout(t);
                articleTimers.delete(el);
              }
            }
          }
        },
        { threshold: [0.15, 0.35, 0.55] }
      );
    }

    if (!videoObserver) {
      videoObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting && (entry.intersectionRatio >= 0.4 || entry.intersectionRect.height >= 220)) {
              const vid = entry.target;
              setTimeout(() => {
                if (isElementVisiblyCentered(vid)) {
                  const id = extractVideoId(vid);
                  if (id) recordItem(id);
                }
              }, 420);
            }
          }
        },
        { threshold: [0.25, 0.5, 0.75] }
      );
    }

    const scanDom = () => {
      document.querySelectorAll('article:not([data-installow-watched]), [role="article"]:not([data-installow-watched]), [role="dialog"]:not([data-installow-watched])').forEach((art) => {
        art.setAttribute("data-installow-watched", "1");
        articleObserver.observe(art);
      });
      document.querySelectorAll("video:not([data-installow-watched])").forEach((vid) => {
        vid.setAttribute("data-installow-watched", "1");
        videoObserver.observe(vid);
        const onPlayOrLoad = () => {
          if (isElementVisiblyCentered(vid)) {
            const id = extractVideoId(vid);
            if (id) recordItem(id);
          }
        };
        vid.addEventListener("playing", onPlayOrLoad, { passive: true });
        vid.addEventListener("loadeddata", onPlayOrLoad, { passive: true });
      });
      updateLogoBadgePosition();
    };

    const scheduleScanDom = () => {
      clearTimeout(scanDebounceTimer);
      scanDebounceTimer = setTimeout(scanDom, 150);
    };

    scanDom();

    const mo = new MutationObserver(() => {
      scheduleScanDom();
    });
    mo.observe(document.body, { childList: true, subtree: true });
  }

  function checkCurrentRoute() {
    const id = extractShortcodeFromHref(window.location.pathname);
    if (id) recordItem(id);
    updateLogoBadgePosition();
  }

  // Hook SPA navigation on History.prototype + poll href changes every 450ms
  const origPushState = History.prototype.pushState;
  History.prototype.pushState = function (...args) {
    const ret = origPushState.apply(this, args);
    setTimeout(scanVisibleMediaNow, 180);
    return ret;
  };
  const origReplaceState = History.prototype.replaceState;
  History.prototype.replaceState = function (...args) {
    const ret = origReplaceState.apply(this, args);
    setTimeout(scanVisibleMediaNow, 180);
    return ret;
  };
  window.addEventListener("popstate", () => setTimeout(scanVisibleMediaNow, 180));
  window.addEventListener("scroll", () => {
    updateLogoBadgePosition();
    clearTimeout(scanDebounceTimer);
    scanDebounceTimer = setTimeout(scanVisibleMediaNow, 260);
  }, { passive: true });
  setInterval(() => {
    if (window.location.href !== lastKnownHref) {
      lastKnownHref = window.location.href;
      setTimeout(scanVisibleMediaNow, 160);
    } else if (window.location.pathname.startsWith("/reel")) {
      scanVisibleMediaNow();
    }
  }, 500);

  // --- 3. Freeze & Mute When Limit Exceeded or On Break ---
  function freezeAndMutePage() {
    isOverLimit = true;
    document.querySelectorAll("video, audio").forEach((media) => {
      try {
        media.pause();
        media.muted = true;
      } catch {}
    });
    if (document.documentElement && !document.getElementById("installow-freeze-veil")) {
      const veil = document.createElement("div");
      veil.id = "installow-freeze-veil";
      document.documentElement.appendChild(veil);
    }
  }

  function attachBreakHoldCloseControl(veil) {
    if (document.getElementById("installow-break-close-wrap")) return;
    const wrap = document.createElement("div");
    wrap.id = "installow-break-close-wrap";

    const btn = document.createElement("button");
    btn.id = "installow-break-close-btn";
    btn.type = "button";
    btn.title = "Hold for 3 seconds to close break";
    btn.innerHTML = `
      <svg id="installow-break-close-ring" viewBox="0 0 48 48">
        <circle class="ring-track" cx="24" cy="24" r="20" />
        <circle class="ring-arc" cx="24" cy="24" r="20" />
      </svg>
      <span id="installow-break-close-x">✕</span>
    `;

    const hint = document.createElement("span");
    hint.id = "installow-break-hold-hint";
    hint.textContent = "Hold 3s";

    wrap.appendChild(btn);
    wrap.appendChild(hint);
    veil.appendChild(wrap);

    const arc = btn.querySelector(".ring-arc");
    const circumference = 2 * Math.PI * 20; // 125.66
    const HOLD_MS = 3000;
    let holdStart = 0;
    let rafId = null;
    let completed = false;

    const resetHold = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (!completed) {
        btn.classList.remove("holding");
        arc.style.strokeDashoffset = String(circumference);
        hint.textContent = "Hold 3s";
      }
    };

    const tickHold = (now) => {
      const elapsed = now - holdStart;
      const progress = Math.min(1, elapsed / HOLD_MS);
      arc.style.strokeDashoffset = String(circumference * (1 - progress));
      const secsLeft = Math.max(1, Math.ceil((HOLD_MS - elapsed) / 1000));
      hint.textContent = `${secsLeft}s...`;

      if (progress >= 1 && !completed) {
        completed = true;
        rafId = null;
        hint.textContent = "Resuming!";
        safeSendMessage({ type: "CANCEL_BREAK_EARLY" }).then(() => {
          resumeFromBreak();
        });
        return;
      }
      rafId = requestAnimationFrame(tickHold);
    };

    const startHold = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (completed || rafId) return;
      holdStart = performance.now();
      btn.classList.add("holding");
      rafId = requestAnimationFrame(tickHold);
    };

    btn.addEventListener("pointerdown", startHold);
    btn.addEventListener("pointerup", resetHold);
    btn.addEventListener("pointerleave", resetHold);
    btn.addEventListener("pointercancel", resetHold);
  }

  function pauseForBreak(breakUntilTs, hasDesktopWidget = false) {
    isOnBreak = true;
    breakBunnyStopRequested = false;
    document.querySelectorAll("video, audio").forEach((media) => {
      try {
        if (!media.paused) media.setAttribute("data-installow-was-playing", "1");
        media.pause();
        media.muted = true;
      } catch {}
    });
    if (!document.documentElement) return;
    let veil = document.getElementById("installow-break-veil");
    if (!veil) {
      veil = document.createElement("div");
      veil.id = "installow-break-veil";
      const banner = document.createElement("div");
      banner.id = "installow-break-banner";
      veil.appendChild(banner);
      if (!hasDesktopWidget) {
        attachBreakHoldCloseControl(veil);
      }
      document.documentElement.appendChild(veil);
    } else if (hasDesktopWidget) {
      const existingWrap = document.getElementById("installow-break-close-wrap");
      if (existingWrap) existingWrap.remove();
    }
    const updateBanner = () => {
      const banner = document.getElementById("installow-break-banner");
      if (!banner) return;
      const rem = Math.max(0, Math.ceil((breakUntilTs - Date.now()) / 1000));
      const m = String(Math.floor(rem / 60)).padStart(2, "0");
      const s = String(rem % 60).padStart(2, "0");
      banner.textContent = `Break • ${m}:${s}`;
      if (rem <= 0) {
        resumeFromBreak();
      }
    };
    updateBanner();
    clearInterval(breakCountdownTimer);
    breakCountdownTimer = setInterval(updateBanner, 500);
  }

  function resumeFromBreak() {
    isOnBreak = false;
    breakBunnyStopRequested = true;
    clearInterval(breakCountdownTimer);
    breakCountdownTimer = null;
    const veil = document.getElementById("installow-break-veil");
    if (veil) veil.remove();
    document.querySelectorAll("video, audio").forEach((media) => {
      try {
        media.muted = false;
        if (media.getAttribute("data-installow-was-playing") === "1") {
          media.removeAttribute("data-installow-was-playing");
          media.play().catch(() => {});
        }
      } catch {}
    });
  }

  // --- 4. Cute In-Page SVG Bunny Fallback ---
  function buildBunnySvg(theme = {}) {
    const fur = theme.fur || "#fffafc";
    const stroke = theme.stroke || "#e686a9";
    const inner = theme.inner || "#ffb4cf";
    const tummy = theme.tummy || "#fff0f6";
    return `
      <svg viewBox="0 0 140 140" width="150" height="150" xmlns="http://www.w3.org/2000/svg">
        <!-- Fluffy Multi-Puff Cotton Tail -->
        <circle cx="32" cy="96" r="10" fill="${fur}" stroke="${stroke}" stroke-width="2.2"/>
        <circle cx="37" cy="90" r="8" fill="${fur}" stroke="${stroke}" stroke-width="2"/>
        <circle cx="38" cy="101" r="8" fill="${fur}" stroke="${stroke}" stroke-width="2"/>
        <!-- Left & Right Ears -->
        <g id="bunny-ears">
          <ellipse cx="55" cy="34" rx="11" ry="27" transform="rotate(-10 55 34)" fill="${fur}" stroke="${stroke}" stroke-width="2.4"/>
          <ellipse cx="55" cy="36" rx="5.5" ry="18" transform="rotate(-10 55 36)" fill="${inner}"/>
          <ellipse cx="83" cy="34" rx="11" ry="27" transform="rotate(10 83 34)" fill="${fur}" stroke="${stroke}" stroke-width="2.4"/>
          <ellipse cx="83" cy="36" rx="5.5" ry="18" transform="rotate(10 83 36)" fill="${inner}"/>
        </g>
        <!-- Body & Cozy Tummy -->
        <ellipse cx="69" cy="96" rx="29" ry="24" fill="${fur}" stroke="${stroke}" stroke-width="2.4"/>
        <ellipse cx="69" cy="100" rx="17" ry="15" fill="${tummy}"/>
        <!-- Left & Right Hind Feet -->
        <ellipse id="bunny-foot-l" cx="52" cy="119" rx="13" ry="7.5" fill="${fur}" stroke="${stroke}" stroke-width="2.4"/>
        <ellipse id="bunny-foot-r" cx="86" cy="119" rx="13" ry="7.5" fill="${fur}" stroke="${stroke}" stroke-width="2.4"/>
        <!-- Left Paw -->
        <ellipse id="bunny-left-arm" cx="43" cy="92" rx="7" ry="10" transform="rotate(20 43 92)" fill="${fur}" stroke="${stroke}" stroke-width="2.4"/>
        <!-- Fluffy Head & Forehead Curl -->
        <ellipse cx="69" cy="64" rx="28" ry="23" fill="${fur}" stroke="${stroke}" stroke-width="2.4"/>
        <ellipse cx="69" cy="41" rx="5" ry="4" fill="${fur}" stroke="${stroke}" stroke-width="1.8"/>
        <ellipse cx="69" cy="44" rx="8" ry="4" fill="${fur}"/>
        <!-- Rosy Cheeks -->
        <ellipse cx="48" cy="70" rx="6" ry="3.8" fill="#ff97bd" opacity="0.78"/>
        <ellipse cx="90" cy="70" rx="6" ry="3.8" fill="#ff97bd" opacity="0.78"/>
        <!-- Sparkling Eyes + Happy Eyes -->
        <g id="bunny-eyes-normal">
          <circle cx="57" cy="62" r="4.5" fill="#38212e"/>
          <circle cx="55.5" cy="60.2" r="1.5" fill="#ffffff"/>
          <circle cx="58.5" cy="63.3" r="0.8" fill="#ffffff"/>
          <circle cx="81" cy="62" r="4.5" fill="#38212e"/>
          <circle cx="79.5" cy="60.2" r="1.5" fill="#ffffff"/>
          <circle cx="82.5" cy="63.3" r="0.8" fill="#ffffff"/>
        </g>
        <g id="bunny-eyes-happy" style="display:none">
          <path d="M52 63 Q57 57 62 63" fill="none" stroke="#38212e" stroke-width="2.5" stroke-linecap="round"/>
          <path d="M76 63 Q81 57 86 63" fill="none" stroke="#38212e" stroke-width="2.5" stroke-linecap="round"/>
        </g>
        <!-- Whiskers -->
        <line x1="40" y1="65" x2="50" y2="67" stroke="#d890ab" stroke-width="1.3" stroke-linecap="round"/>
        <line x1="40" y1="70" x2="50" y2="69" stroke="#d890ab" stroke-width="1.3" stroke-linecap="round"/>
        <line x1="88" y1="67" x2="98" y2="65" stroke="#d890ab" stroke-width="1.3" stroke-linecap="round"/>
        <line x1="88" y1="69" x2="98" y2="70" stroke="#d890ab" stroke-width="1.3" stroke-linecap="round"/>
        <!-- Pink Nose & Smile -->
        <ellipse cx="69" cy="68" rx="3.6" ry="2.4" fill="#ff6397"/>
        <path d="M64 72 Q69 76 74 72" fill="none" stroke="#b56582" stroke-width="2" stroke-linecap="round"/>
        <!-- Cute Reaching Right Arm / Paw -->
        <g id="bunny-right-arm" transform="translate(91, 82) rotate(0)">
          <ellipse cx="0" cy="-10" rx="7.5" ry="14" fill="${fur}" stroke="${stroke}" stroke-width="2.4"/>
          <circle cx="0" cy="-21" r="4" fill="${inner}"/>
          <circle cx="-3.5" cy="-25" r="1.7" fill="${inner}"/>
          <circle cx="0" cy="-26" r="1.7" fill="${inner}"/>
          <circle cx="3.5" cy="-25" r="1.7" fill="${inner}"/>
        </g>
      </svg>
    `;
  }

  function easeOutBack(t) {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function runInPageBunny(count, tabCenterRatio, previewOnly) {
    if (bunnyActive) return;
    bunnyActive = true;

    if (!previewOnly) {
      freezeAndMutePage();
    }

    const stage = document.createElement("div");
    stage.id = "installow-bunny-stage";

    const actor = document.createElement("div");
    actor.id = "installow-bunny-actor";
    actor.innerHTML = buildBunnySvg();

    const pill = document.createElement("div");
    pill.id = "installow-bunny-count-pill";
    pill.textContent = String(count);
    actor.appendChild(pill);

    const tapRing = document.createElement("div");
    tapRing.id = "installow-tap-ring";

    stage.appendChild(actor);
    stage.appendChild(tapRing);
    (document.documentElement || document.body).appendChild(stage);

    const rightArm = actor.querySelector("#bunny-right-arm");
    const footL = actor.querySelector("#bunny-foot-l");
    const footR = actor.querySelector("#bunny-foot-r");
    const ears = actor.querySelector("#bunny-ears");
    const eyesNormal = actor.querySelector("#bunny-eyes-normal");
    const eyesHappy = actor.querySelector("#bunny-eyes-happy");

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const startX = vw * 0.5;
    const startY = vh + 95;
    const entryY = vh - 90;
    const targetX = Math.max(95, Math.min(vw - 95, vw * (tabCenterRatio || 0.5)));
    const targetY = 66;

    const tPeek = 900;
    const tTravel = 2900;
    const tAim = 780;
    const tClick = 460;
    const tBye = 780;
    const numCycles = 4;
    const startTime = performance.now();
    let prevY = startY;
    let prevTime = startTime;
    let tapped = false;

    function animate(now) {
      const dt = Math.max(0.004, Math.min(0.05, (now - prevTime) / 1000));
      prevTime = now;
      const elapsed = now - startTime;

      let curX = targetX;
      let curY = targetY;
      let sx = 1;
      let sy = 1;
      let step = 0;

      if (elapsed <= tPeek) {
        const u = elapsed / tPeek;
        curX = startX;
        if (u < 0.55) {
          curY = startY + (entryY - startY) * easeOutBack(u / 0.55);
        } else {
          curY = entryY;
          const look = Math.sin(((u - 0.55) / 0.45) * Math.PI * 2) * 3;
          curX = startX + look;
        }
      } else if (elapsed <= tPeek + tTravel) {
        const u = (elapsed - tPeek) / tTravel;
        const cycleF = u * numCycles;
        const cIdx = Math.floor(cycleF);
        const cU = cycleF - cIdx;
        let progress = 0;
        let lift = 0;
        if (cU < 0.38) {
          const lw = cU / 0.38;
          progress = (cIdx + 0.22 * (0.5 - 0.5 * Math.cos(Math.PI * lw))) / numCycles;
          step = Math.sin(lw * Math.PI * 3);
          if (lw > 0.72) {
            const crouch = (lw - 0.72) / 0.28;
            sx = 1 + 0.12 * crouch;
            sy = 1 - 0.11 * crouch;
          }
        } else {
          const lj = (cU - 0.38) / 0.62;
          progress = (cIdx + 0.22 + 0.78 * (0.5 - 0.5 * Math.cos(Math.PI * lj))) / numCycles;
          const arc = 4 * lj * (1 - lj);
          lift = 32 * arc;
          sx = lj > 0.85 ? 1 + 0.12 * ((lj - 0.85) / 0.15) : 1 - 0.08 * arc;
          sy = lj > 0.85 ? 1 - 0.1 * ((lj - 0.85) / 0.15) : 1 + 0.1 * arc;
        }
        curX = startX + (targetX - startX) * progress;
        curY = entryY + (targetY - entryY) * progress - lift;
      } else if (elapsed <= tPeek + tTravel + tAim) {
        const u = (elapsed - tPeek - tTravel) / tAim;
        const reach = 0.5 - 0.5 * Math.cos(Math.PI * u);
        if (rightArm) {
          rightArm.setAttribute("transform", `translate(91, ${82 - 36 * reach}) rotate(${-24 * reach})`);
        }
      } else if (elapsed <= tPeek + tTravel + tAim + tClick) {
        const u = (elapsed - tPeek - tTravel - tAim) / tClick;
        const press = Math.sin(Math.min(1, u * 1.4) * Math.PI) * 5;
        if (rightArm) {
          rightArm.setAttribute("transform", `translate(91, ${46 + press}) rotate(-24)`);
        }
        if (eyesNormal) eyesNormal.style.display = "none";
        if (eyesHappy) eyesHappy.style.display = "inline";
        if (u >= 0.25 && !tapped) {
          tapped = true;
          tapRing.style.left = `${targetX + 18}px`;
          tapRing.style.top = `10px`;
          tapRing.classList.add("pop");
          if (!previewOnly) {
            setTimeout(() => safeSendMessage({ type: "CLOSE_THIS_TAB" }), 220);
          }
        }
      } else if (elapsed <= tPeek + tTravel + tAim + tClick + tBye) {
        const u = (elapsed - tPeek - tTravel - tAim - tClick) / tBye;
        curY = targetY + Math.pow(u, 1.5) * 155;
        if (rightArm) {
          const wave = Math.sin(u * Math.PI * 4) * 16 * (1 - u);
          rightArm.setAttribute("transform", `translate(91, ${82 - 20 * (1 - u)}) rotate(${wave})`);
        }
      } else {
        if (previewOnly) {
          stage.remove();
          bunnyActive = false;
        }
        return;
      }

      const vy = (curY - prevY) / dt;
      prevY = curY;
      const earLag = Math.max(-6, Math.min(6, vy * 0.012));

      if (footL) footL.setAttribute("cy", String(119 + step * 5));
      if (footR) footR.setAttribute("cy", String(119 - step * 5));
      if (ears) ears.setAttribute("transform", `translate(0, ${earLag})`);

      actor.style.left = `${curX}px`;
      actor.style.top = `${curY}px`;
      actor.style.transform = `translate(-50%, -50%) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
      requestAnimationFrame(animate);
    }

    requestAnimationFrame(animate);
  }

  function runInPageBreakBunny(durationSeconds, count, previewOnly) {
    if (bunnyActive) return;
    bunnyActive = true;

    const stage = document.createElement("div");
    stage.id = "installow-bunny-stage";

    const specs = [
      { fur: "#fffafc", stroke: "#e686a9", inner: "#ffb4cf", tummy: "#fff0f6", sx: 1.0, sy: 1.0, showCount: true },
      { fur: "#ebf6ff", stroke: "#5c9ce6", inner: "#ffd1dc", tummy: "#d0ebff", sx: 1.12, sy: 0.94, showCount: false },
      { fur: "#fff5e1", stroke: "#e59454", inner: "#ffb8b8", tummy: "#ffe3b8", sx: 0.88, sy: 1.12, showCount: false },
      { fur: "#f6edff", stroke: "#a374db", inner: "#ffb5e8", tummy: "#ead9ff", sx: 0.78, sy: 0.80, showCount: false }
    ];

    const actors = specs.map((sp, idx) => {
      const el = document.createElement("div");
      el.className = "installow-bunny-roam-actor";
      el.style.cssText = "position:absolute;width:150px;height:150px;transform:translate(-50%,-50%);";
      el.innerHTML = buildBunnySvg(sp);

      let pill = null;
      if (sp.showCount) {
        pill = document.createElement("div");
        pill.id = "installow-bunny-count-pill";
        pill.textContent = String(count);
        el.appendChild(pill);
      }
      stage.appendChild(el);

      const startX = Math.max(80, Math.min(window.innerWidth - 80, window.innerWidth * 0.5 + (idx - 1.5) * 90));
      return {
        idx,
        sp,
        el,
        pill,
        footL: el.querySelector("#bunny-foot-l"),
        footR: el.querySelector("#bunny-foot-r"),
        ears: el.querySelector("#bunny-ears"),
        eyesNormal: el.querySelector("#bunny-eyes-normal"),
        eyesHappy: el.querySelector("#bunny-eyes-happy"),
        bx: startX,
        by: window.innerHeight + 80 + idx * 20,
        prevY: window.innerHeight + 80,
        tx: startX,
        ty: window.innerHeight - 120 - (idx % 2) * 35,
        facing: idx % 2 === 0 ? 1 : -1,
        mode: "enter",
        modeUntil: 0.85
      };
    });

    (document.documentElement || document.body).appendChild(stage);

    let cursorUntil = 0;
    const startTime = performance.now();
    let prevTime = startTime;

    const onMouseMove = (e) => {
      cursorUntil = (performance.now() - startTime) / 1000 + 3.2;
      const offs = [[-82, 14], [82, 14], [-55, -58], [55, 70]];
      actors.forEach((a, i) => {
        if (a.mode !== "enter" && a.mode !== "bye") a.mode = "follow";
        a.tx = Math.max(85, Math.min(window.innerWidth - 85, e.clientX + offs[i][0]));
        a.ty = Math.max(85, Math.min(window.innerHeight - 85, e.clientY + offs[i][1]));
      });
    };
    window.addEventListener("mousemove", onMouseMove, { passive: true });

    function tick(now) {
      const dt = Math.max(0.004, Math.min(0.05, (now - prevTime) / 1000));
      prevTime = now;
      const elapsed = (now - startTime) / 1000;

      let allExited = true;
      for (const a of actors) {
        if ((elapsed >= durationSeconds || (!previewOnly && breakBunnyStopRequested)) && a.mode !== "bye") {
          a.mode = "bye";
        }

        let sx = 1;
        let sy = 1;
        let step = 0;
        let lift = 0;

        if (a.mode === "enter") {
          allExited = false;
          const u = Math.min(1, elapsed / 0.9);
          const destY = window.innerHeight - 110 - (a.idx % 2) * 35;
          a.by = (window.innerHeight + 80 + a.idx * 20) + (destY - (window.innerHeight + 80 + a.idx * 20)) * easeOutBack(u);
          if (elapsed >= a.modeUntil) {
            a.mode = "wander";
            a.tx = 90 + Math.random() * Math.max(100, window.innerWidth - 180);
            a.ty = 95 + Math.random() * Math.max(100, window.innerHeight - 190);
            a.modeUntil = elapsed + 2.5 + Math.random() * 2;
          }
        } else if (a.mode === "bye") {
          a.by += dt * (205 + a.idx * 15);
          if (a.eyesNormal) a.eyesNormal.style.display = "none";
          if (a.eyesHappy) a.eyesHappy.style.display = "inline";
          if (a.by <= window.innerHeight + 115) allExited = false;
        } else {
          allExited = false;
          if (elapsed >= a.modeUntil) {
            if (elapsed < cursorUntil) {
              a.mode = "follow";
              a.modeUntil = elapsed + 3.0;
            } else {
              const r = Math.random();
              if (r < 0.55) {
                a.mode = "wander";
                a.tx = 90 + Math.random() * Math.max(100, window.innerWidth - 180);
                a.ty = 95 + Math.random() * Math.max(100, window.innerHeight - 190);
                a.modeUntil = elapsed + 2.8 + Math.random() * 1.6;
              } else if (r < 0.78) {
                a.mode = "binky";
                a.modeUntil = elapsed + 1.3;
              } else {
                a.mode = "nap";
                a.modeUntil = elapsed + 2.2;
              }
            }
          }

          const dx = a.tx - a.bx;
          const dy = a.ty - a.by;
          const dist = Math.hypot(dx, dy);

          if ((a.mode === "follow" || a.mode === "wander") && dist > 10) {
            a.facing = dx >= 0 ? 1 : -1;
            const speed = a.mode === "follow" ? 190 : 128;
            const move = Math.min(dist, speed * dt);
            a.bx += (dx / dist) * move;
            a.by += (dy / dist) * move;
            const hc = ((elapsed + a.idx * 0.25) * 1.9) % 1;
            if (hc < 0.35) {
              step = Math.sin((hc / 0.35) * Math.PI * 2);
            } else {
              const lj = (hc - 0.35) / 0.65;
              const arc = 4 * lj * (1 - lj);
              lift = 26 * arc;
              sx = 1 - 0.07 * arc;
              sy = 1 + 0.09 * arc;
            }
            if (a.eyesNormal) a.eyesNormal.style.display = "inline";
            if (a.eyesHappy) a.eyesHappy.style.display = "none";
          } else if (a.mode === "binky") {
            const u = 1 - Math.max(0, (a.modeUntil - elapsed) / 1.3);
            lift = 34 * (4 * u * (1 - u));
            if (a.eyesNormal) a.eyesNormal.style.display = "none";
            if (a.eyesHappy) a.eyesHappy.style.display = "inline";
          } else if (a.mode === "nap") {
            sx = 1.12;
            sy = 0.88;
            if (a.eyesNormal) a.eyesNormal.style.display = "none";
            if (a.eyesHappy) a.eyesHappy.style.display = "inline";
          }
        }

        const drawY = a.by - lift;
        const vy = (drawY - a.prevY) / dt;
        a.prevY = drawY;
        const earLag = Math.max(-6, Math.min(6, vy * 0.012));

        if (a.footL) a.footL.setAttribute("cy", String(119 + step * 5));
        if (a.footR) a.footR.setAttribute("cy", String(119 - step * 5));
        if (a.ears) a.ears.setAttribute("transform", `translate(0, ${earLag})`);

        a.el.style.left = `${a.bx}px`;
        a.el.style.top = `${drawY}px`;
        a.el.style.transform = `translate(-50%, -50%) scale(${(sx * a.sp.sx * a.facing).toFixed(3)}, ${(sy * a.sp.sy).toFixed(3)})`;
        if (a.pill) a.pill.style.transform = `scaleX(${a.facing})`;
      }

      if (allExited) {
        window.removeEventListener("mousemove", onMouseMove);
        stage.remove();
        bunnyActive = false;
        if (!previewOnly) resumeFromBreak();
        return;
      }

      requestAnimationFrame(tick);
    }

    requestAnimationFrame(tick);
  }

  // --- 5. Runtime Message Listener ---
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || !msg.type) return;

    if (msg.type === "PING_CONTENT") {
      sendResponse({ alive: true });
      return;
    }

    if (msg.type === "STATS_UPDATED") {
      if (typeof msg.itemCount === "number") {
        currentCount = msg.itemCount;
        updateLogoBadgePosition();
      }
      if (typeof msg.usedSeconds === "number" && typeof msg.limitSeconds === "number") {
        isOverLimit = msg.usedSeconds >= msg.limitSeconds;
      }
    } else if (msg.type === "FREEZE_AND_MUTE") {
      if (typeof msg.itemCount === "number") currentCount = msg.itemCount;
      freezeAndMutePage();
    } else if (msg.type === "PAUSE_FOR_BREAK") {
      if (typeof msg.itemCount === "number") currentCount = msg.itemCount;
      pauseForBreak(msg.breakUntilTs || (Date.now() + 120000), Boolean(msg.hasDesktopWidget));
    } else if (msg.type === "RESUME_FROM_BREAK") {
      resumeFromBreak();
    } else if (msg.type === "START_INPAGE_BUNNY") {
      const count = typeof msg.itemCount === "number" ? msg.itemCount : currentCount;
      runInPageBunny(count, msg.tabCenterRatio, Boolean(msg.previewOnly));
    } else if (msg.type === "START_INPAGE_BREAK_BUNNY") {
      const count = typeof msg.itemCount === "number" ? msg.itemCount : currentCount;
      runInPageBreakBunny(msg.durationSeconds || 120, count, Boolean(msg.previewOnly));
    }
  });

  // --- 6. Initialization & Heartbeat ---
  function initQuotaCheck() {
    safeSendMessage({ type: "INIT_TAB" }).then((resp) => {
      if (!resp) return;
      if (typeof resp.itemCount === "number") currentCount = resp.itemCount;
      if (resp.overLimit) {
        freezeAndMutePage();
      } else if (resp.onBreak && resp.breakUntilTs) {
        pauseForBreak(resp.breakUntilTs, Boolean(resp.hasDesktopWidget));
      }
      updateLogoBadgePosition();
    });
  }

  let detectedHandleSent = false;

  function detectLoggedInHandle() {
    if (detectedHandleSent) return;
    const profileImg = document.querySelector('nav img[alt$="profile picture"], a[role="link"] img[alt$="profile picture"]');
    if (profileImg) {
      const link = profileImg.closest('a[href^="/"]');
      const href = link?.getAttribute("href") || "";
      const match = href.match(/^\/([A-Za-z0-9._]+)\/?$/);
      if (match && !["explore", "reels", "direct", "accounts", "stories"].includes(match[1])) {
        detectedHandleSent = true;
        safeSendMessage({ type: "SET_PROFILE_HANDLE", handle: `@${match[1]}` });
      }
    }
  }

  function connectWatcherPort() {
    try {
      if (!chrome?.runtime?.id) return;
      const port = chrome.runtime.connect({ name: "ig-watcher" });
      port.onDisconnect.addListener(() => {
        setTimeout(() => {
          if (chrome?.runtime?.id && !isOverLimit) {
            connectWatcherPort();
          }
        }, 1500);
      });
    } catch {}
  }

  function start() {
    connectWatcherPort();
    setupObservers();
    checkCurrentRoute();
    updateLogoBadgePosition();
    initQuotaCheck();
    detectLoggedInHandle();
    setTimeout(detectLoggedInHandle, 2500);
    setTimeout(scanVisibleMediaNow, 650);

    window.addEventListener("resize", updateLogoBadgePosition, { passive: true });

    // 1-second active usage heartbeat (does not stall if popup/DevTools briefly takes focus)
    setInterval(() => {
      if (document.visibilityState === "visible" && !isOverLimit && !isOnBreak) {
        safeSendMessage({ type: "HEARTBEAT" }).then((resp) => {
          if (!resp) return;
          if (typeof resp.itemCount === "number") {
            currentCount = resp.itemCount;
            updateLogoBadgePosition();
          }
          if (resp.overLimit) {
            freezeAndMutePage();
          } else if (resp.onBreak && resp.breakUntilTs) {
            pauseForBreak(resp.breakUntilTs);
          }
        });
      }
    }, 1000);
  }

  initQuotaCheck();

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
