package com.installow.bunnyguard

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.AccessibilityServiceInfo
import android.graphics.Rect
import android.os.Handler
import android.os.Looper
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import java.util.Locale
import java.util.regex.Pattern

class BunnyAccessibilityService : AccessibilityService() {

    companion object {
        @Volatile
        var instance: BunnyAccessibilityService? = null
            private set

        private val BROWSER_PACKAGES = setOf(
            "com.android.chrome",
            "com.chrome.beta",
            "com.chrome.dev",
            "com.chrome.canary",
            "com.sec.android.app.sbrowser",
            "org.mozilla.firefox",
            "org.mozilla.fenix",
            "com.microsoft.emmx",
            "com.brave.browser",
            "com.opera.browser",
            "com.opera.mini.native",
            "com.duckduckgo.mobile.android",
            "com.kiwibrowser.browser",
            "com.vivaldi.browser",
            "com.UCMobile.intl"
        )

        private val URL_BAR_HINTS = listOf(
            "url_bar", "location_bar", "url_bar_text",
            "mozac_browser_toolbar_url_view", "search_box_text",
            "url_field", "address_bar", "omnibox"
        )

        private val SHORTCODE_PATTERN = Pattern.compile("/(p|reel|reels)/([A-Za-z0-9_-]+)")
        private val IG_DOMAIN_PATTERN = Pattern.compile(
            "(?:https?://)?(?:[a-z0-9-]+\\.)*instagram\\.com(?:/|$|\\?|#)",
            Pattern.CASE_INSENSITIVE
        )
        private val HANDLE_PATTERN = Pattern.compile("^@?([A-Za-z0-9._]{2,30})$")

        private fun isTransientSystemPackage(pkg: String): Boolean {
            return pkg == "com.android.systemui" ||
                pkg.contains("inputmethod", ignoreCase = true) ||
                pkg.contains("keyboard", ignoreCase = true) ||
                pkg == "com.google.android.gms"
        }
    }

    private lateinit var store: BunnyStore
    private lateinit var engine: BunnyGuardianEngine
    private val handler = Handler(Looper.getMainLooper())

    private var lastBrowserPkg: String? = null
    private var browserWasOnIg = false
    private var lastBrowserIgConfirmedAt = 0L

    private var pendingScanRunnable: Runnable? = null
    private val pendingItemCandidates = LinkedHashMap<String, Long>()

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
        store = BunnyStore.get(this)
        engine = BunnyGuardianEngine.get(this)
        engine.attachAccessibilityContext(this)
        BunnyGuardianService.start(this)

        serviceInfo = serviceInfo?.apply {
            eventTypes = AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED or
                AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED or
                AccessibilityEvent.TYPE_VIEW_SCROLLED
            feedbackType = AccessibilityServiceInfo.FEEDBACK_GENERIC
            flags = AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS or
                AccessibilityServiceInfo.FLAG_RETRIEVE_INTERACTIVE_WINDOWS or
                AccessibilityServiceInfo.FLAG_INCLUDE_NOT_IMPORTANT_VIEWS
            notificationTimeout = 90
        }

        evaluateCurrentForeground(allowOpenRecord = false)
    }

    override fun onDestroy() {
        if (::engine.isInitialized) {
            engine.detachAccessibilityContext()
        }
        if (instance === this) instance = null
        super.onDestroy()
    }

    override fun onInterrupt() {}

    fun performHomeAction(): Boolean {
        return try {
            performGlobalAction(GLOBAL_ACTION_HOME)
        } catch (_: Exception) {
            false
        }
    }

    fun pollForegroundAndScan() {
        evaluateCurrentForeground(allowOpenRecord = false)
        val source = engine.activeSourceLabel ?: return
        findForegroundAppRoot()?.second?.let { root ->
            scanVisibleInstagramItems(root, source == "Chrome Web")
        }
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null) return
        val pkg = event.packageName?.toString() ?: return
        if (pkg == packageName) return

        when (event.eventType) {
            AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED -> {
                evaluateCurrentForeground(allowOpenRecord = true, hintPackage = pkg)
                if (BunnyGuardianEngine.isInstagramPackage(pkg) || BROWSER_PACKAGES.contains(pkg)) {
                    handler.postDelayed({ evaluateCurrentForeground(allowOpenRecord = true, hintPackage = pkg) }, 160L)
                    scheduleContentScan(220L)
                }
            }
            AccessibilityEvent.TYPE_VIEW_SCROLLED,
            AccessibilityEvent.TYPE_WINDOW_CONTENT_CHANGED -> {
                if (BunnyGuardianEngine.isInstagramPackage(pkg) || BROWSER_PACKAGES.contains(pkg)) {
                    evaluateCurrentForeground(allowOpenRecord = true, hintPackage = pkg)
                    scheduleContentScan(280L)
                }
            }
        }
    }

    private fun findForegroundAppRoot(): Pair<String, AccessibilityNodeInfo>? {
        val activeRoot = rootInActiveWindow
        val activePkg = activeRoot?.packageName?.toString()
        if (activeRoot != null && !activePkg.isNullOrBlank() &&
            activePkg != packageName && !isTransientSystemPackage(activePkg)
        ) {
            return activePkg to activeRoot
        }

        try {
            val winList = windows
            if (!winList.isNullOrEmpty()) {
                val appWin = winList.firstOrNull { w ->
                    w.type == AccessibilityWindowInfo.TYPE_APPLICATION &&
                        (w.isFocused || w.isActive) &&
                        w.root?.packageName?.toString()?.let { it != packageName && !isTransientSystemPackage(it) } == true
                } ?: winList.firstOrNull { w ->
                    w.type == AccessibilityWindowInfo.TYPE_APPLICATION &&
                        w.root?.packageName?.toString()?.let { it != packageName && !isTransientSystemPackage(it) } == true
                }
                val root = appWin?.root
                val pkg = root?.packageName?.toString()
                if (root != null && !pkg.isNullOrBlank()) {
                    return pkg to root
                }
            }
        } catch (_: Exception) {}

        return null
    }

    private fun evaluateCurrentForeground(allowOpenRecord: Boolean, hintPackage: String? = null) {
        val pair = findForegroundAppRoot()
        val pkg: String
        val root: AccessibilityNodeInfo?
        if (pair != null) {
            pkg = pair.first
            root = pair.second
        } else if (hintPackage != null && BunnyGuardianEngine.isInstagramPackage(hintPackage)) {
            pkg = hintPackage
            root = null
        } else {
            return
        }

        if (isTransientSystemPackage(pkg)) return

        val newSource: String? = when {
            BunnyGuardianEngine.isInstagramPackage(pkg) -> {
                browserWasOnIg = false
                lastBrowserPkg = null
                "Instagram App"
            }
            BROWSER_PACKAGES.contains(pkg) -> {
                if (root != null && isBrowserCurrentlyOnInstagram(pkg, root)) {
                    "Chrome Web"
                } else {
                    null
                }
            }
            else -> {
                browserWasOnIg = false
                lastBrowserPkg = null
                null
            }
        }

        if (newSource == null) {
            pendingItemCandidates.clear()
        }
        engine.onForegroundUpdate(newSource, pkg, allowOpenRecord)
        if (newSource != null && root != null && !store.isOverLimit()) {
            scanVisibleInstagramItems(root, newSource == "Chrome Web")
        }
    }

    private fun isBrowserCurrentlyOnInstagram(pkg: String, root: AccessibilityNodeInfo): Boolean {
        val screenH = resources.displayMetrics.heightPixels
        val urlText = findBrowserUrlBarText(root, screenH)

        if (urlText != null) {
            val clean = urlText.trim()
            val isIg = IG_DOMAIN_PATTERN.matcher(clean).find() &&
                !clean.contains("google.com", ignoreCase = true) &&
                !clean.contains("bing.com", ignoreCase = true) &&
                !clean.contains("duckduckgo.com", ignoreCase = true)
            lastBrowserPkg = pkg
            browserWasOnIg = isIg
            if (isIg) {
                lastBrowserIgConfirmedAt = System.currentTimeMillis()
                extractUrlShortcode(clean)?.let { code ->
                    engine.onItemsRecorded(listOf(code))
                }
            }
            return isIg
        }

        if (lastBrowserPkg == pkg && browserWasOnIg &&
            System.currentTimeMillis() - lastBrowserIgConfirmedAt < 45_000L
        ) {
            return true
        }
        return false
    }

    private fun findBrowserUrlBarText(root: AccessibilityNodeInfo, screenH: Int): String? {
        val bounds = Rect()
        val queue = ArrayDeque<Pair<AccessibilityNodeInfo, Int>>()
        queue.add(root to 0)
        var visited = 0

        while (queue.isNotEmpty() && visited < 220) {
            val (node, depth) = queue.removeFirst()
            visited++

            val viewId = node.viewIdResourceName ?: ""
            val lowerId = viewId.lowercase(Locale.US)
            val txt = node.text?.toString()?.trim()

            if (!txt.isNullOrEmpty()) {
                val matchesUrlId = URL_BAR_HINTS.any { lowerId.contains(it) }
                if (matchesUrlId) {
                    return if (txt.contains("Search or type", ignoreCase = true) || txt.equals("New tab", ignoreCase = true)) {
                        "about:blank"
                    } else {
                        txt
                    }
                }
                if (depth <= 10 && node.className?.toString()?.contains("EditText") == true) {
                    node.getBoundsInScreen(bounds)
                    if (bounds.top in 0..(screenH / 4) && txt.contains(".")) {
                        return txt
                    }
                }
            }

            if (depth < 12) {
                for (i in 0 until node.childCount) {
                    node.getChild(i)?.let { queue.add(it to depth + 1) }
                }
            }
        }
        return null
    }

    private fun extractUrlShortcode(url: String): String? {
        val m = SHORTCODE_PATTERN.matcher(url)
        if (m.find()) {
            val kind = if (m.group(1) == "p") "post" else "reel"
            return "$kind:${m.group(2)}"
        }
        return null
    }

    private fun scheduleContentScan(delayMs: Long) {
        pendingScanRunnable?.let { handler.removeCallbacks(it) }
        val r = Runnable {
            val source = engine.activeSourceLabel ?: return@Runnable
            if (store.isOverLimit()) return@Runnable
            findForegroundAppRoot()?.second?.let { root ->
                scanVisibleInstagramItems(root, source == "Chrome Web")
            }
        }
        pendingScanRunnable = r
        handler.postDelayed(r, delayMs)
    }

    private fun scanVisibleInstagramItems(root: AccessibilityNodeInfo, isWeb: Boolean) {
        val screenH = resources.displayMetrics.heightPixels
        val screenW = resources.displayMetrics.widthPixels
        val minMediaH = (screenH * 0.20f).toInt()
        val rect = Rect()

        val foundKeys = LinkedHashSet<String>()
        var reelOrFeedAuthor: String? = null
        var reelOrFeedCaption: String? = null
        var reelLikeCountTxt: String? = null
        var hasLikeBtn = false
        var hasCommentBtn = false
        var hasAudioCue = false
        var isReelsScreen = isWeb && (findBrowserUrlBarText(root, screenH)?.contains("/reel", ignoreCase = true) == true)

        val queue = ArrayDeque<Pair<AccessibilityNodeInfo, Int>>()
        queue.add(root to 0)
        var visited = 0

        while (queue.isNotEmpty() && visited < 1200) {
            val (node, depth) = queue.removeFirst()
            visited++

            val id = (node.viewIdResourceName ?: "").lowercase(Locale.US)
            val desc = node.contentDescription?.toString()?.trim() ?: ""
            val txt = node.text?.toString()?.trim() ?: ""
            node.getBoundsInScreen(rect)
            val onScreen = rect.bottom > 0 && rect.top < screenH && rect.right > 0 && rect.left < screenW &&
                rect.width() > 8 && rect.height() > 8

            if (onScreen) {
                val lowerDesc = desc.lowercase(Locale.US)
                val lowerTxt = txt.lowercase(Locale.US)

                if (lowerDesc == "like" || lowerDesc == "unlike" || lowerDesc.startsWith("like ") || id.contains("like")) {
                    hasLikeBtn = true
                }
                if (lowerDesc == "comment" || lowerDesc == "comments" || lowerDesc.startsWith("comment") || id.contains("comment")) {
                    hasCommentBtn = true
                }
                if (lowerDesc.contains("audio") || lowerTxt.contains("original audio") || id.contains("audio") || id.contains("music")) {
                    hasAudioCue = true
                }

                // 1. Shortcodes in URLs or WebView descriptions
                if (desc.contains("/reel/") || desc.contains("/p/")) {
                    extractUrlShortcode(desc)?.let { foundKeys.add(it) }
                }
                if (txt.contains("/reel/") || txt.contains("/p/")) {
                    extractUrlShortcode(txt)?.let { foundKeys.add(it) }
                }

                // 2. Reels screen markers
                if (id.contains("clips_viewer") || id.contains("reel_viewer") ||
                    id.contains("clips_video") || id.contains("clips_author") ||
                    id.contains("clips_caption") || lowerDesc.contains("reel by ") ||
                    lowerDesc.contains("reel shared by ")
                ) {
                    isReelsScreen = true
                }

                // 3. Author / Caption extraction (avoid top Stories tray rect.top < 28% screenH unless explicit feed header ID)
                val isExplicitAuthorId = id.contains("clips_author") || id.contains("reel_author") ||
                    id.contains("row_feed_photo_profile_name") || id.contains("profile_name")
                val inPostOrReelBody = rect.top >= (screenH * 0.28f).toInt()
                if (isExplicitAuthorId && txt.isNotBlank() && txt.length <= 40) {
                    reelOrFeedAuthor = txt
                } else if (reelOrFeedAuthor == null && inPostOrReelBody && txt.isNotBlank() &&
                    txt.length in 2..32 && !txt.contains(" ") &&
                    HANDLE_PATTERN.matcher(txt).matches() &&
                    lowerTxt !in setOf("instagram", "reels", "follow", "following", "like", "comment", "share", "send", "sponsored")
                ) {
                    reelOrFeedAuthor = txt
                }

                if ((id.contains("clips_caption") || id.contains("row_feed_text") || id.contains("audio_attribution")) && txt.isNotBlank()) {
                    reelOrFeedCaption = txt.take(72)
                } else if (reelOrFeedCaption == null && inPostOrReelBody && txt.length in 8..140 &&
                    !lowerTxt.startsWith("view all") && !lowerTxt.endsWith("ago")
                ) {
                    reelOrFeedCaption = txt.take(72)
                }

                if (reelLikeCountTxt == null && inPostOrReelBody &&
                    (lowerDesc.contains("likes") || lowerTxt.endsWith("likes") || id.contains("like_count"))
                ) {
                    reelLikeCountTxt = (if (desc.isNotBlank()) desc else txt).take(32)
                }

                // 4. Accessibility contentDescription patterns on posts & reels (works even when IDs are obfuscated)
                if ((lowerDesc.startsWith("photo by ") ||
                        lowerDesc.startsWith("photo shared by ") ||
                        lowerDesc.startsWith("video by ") ||
                        lowerDesc.startsWith("video shared by ") ||
                        lowerDesc.startsWith("reel by ") ||
                        lowerDesc.startsWith("reel shared by ") ||
                        lowerDesc.startsWith("post by ") ||
                        lowerDesc.contains("carousel") ||
                        (lowerDesc.contains("likes") && lowerDesc.contains("comments"))) &&
                    rect.height() >= minMediaH
                ) {
                    val prefix = if (lowerDesc.contains("video") || lowerDesc.contains("reel")) "reel" else "post"
                    foundKeys.add("$prefix:${fnvHash(desc.take(160))}")
                }

                // 5. Large feed media container
                val isLargeMedia = rect.height() >= minMediaH && rect.width() >= (screenW * 0.65f).toInt()
                if (!isWeb && isLargeMedia &&
                    (id.contains("row_feed_media") || id.contains("zoomable_view_container") || id.contains("media_group"))
                ) {
                    val sig = "${reelOrFeedAuthor ?: ""}|${reelOrFeedCaption ?: ""}|${desc.take(80)}"
                    if (sig.replace("|", "").isNotBlank()) {
                        val prefix = if (lowerDesc.contains("video") || lowerDesc.contains("reel")) "reel" else "post"
                        foundKeys.add("$prefix:${fnvHash(sig)}")
                    }
                }
            }

            if (depth < 28) {
                for (i in 0 until node.childCount) {
                    node.getChild(i)?.let { queue.add(it to depth + 1) }
                }
            }
        }

        if (isReelsScreen && (!reelOrFeedAuthor.isNullOrBlank() || !reelOrFeedCaption.isNullOrBlank() || !reelLikeCountTxt.isNullOrBlank())) {
            val sig = "${reelOrFeedAuthor ?: ""}|${reelOrFeedCaption ?: ""}|${reelLikeCountTxt ?: ""}"
            foundKeys.add("reel:${fnvHash(sig)}")
        } else if (foundKeys.isEmpty() && hasLikeBtn && hasCommentBtn && (!reelOrFeedAuthor.isNullOrBlank() || !reelOrFeedCaption.isNullOrBlank())) {
            val kind = if (hasAudioCue) "reel" else "post"
            val sig = "${reelOrFeedAuthor ?: ""}|${reelOrFeedCaption ?: ""}|${reelLikeCountTxt ?: ""}"
            foundKeys.add("$kind:${fnvHash(sig)}")
        }

        // Dwell filter (~250ms) so fast flings don't over-count while normal watching never misses
        val now = System.currentTimeMillis()
        val toCommit = ArrayList<String>()
        for (key in foundKeys) {
            val firstSeen = pendingItemCandidates[key]
            if (firstSeen == null) {
                pendingItemCandidates[key] = now
            } else if (now - firstSeen >= 250L) {
                toCommit.add(key)
            }
        }
        val iter = pendingItemCandidates.entries.iterator()
        while (iter.hasNext()) {
            val e = iter.next()
            if (!foundKeys.contains(e.key) && now - e.value > 4500L) {
                iter.remove()
            }
        }

        if (toCommit.isNotEmpty()) {
            engine.onItemsRecorded(toCommit)
        }
    }

    private fun fnvHash(s: String): String {
        var h = 0x811c9dc5.toInt()
        for (ch in s) {
            h = h xor ch.code
            h *= 0x01000193
        }
        return Integer.toUnsignedString(h, 36)
    }
}
