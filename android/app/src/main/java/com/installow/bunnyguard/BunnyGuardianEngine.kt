package com.installow.bunnyguard

import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.widget.Toast

class BunnyGuardianEngine private constructor(context: Context) {

    companion object {
        @Volatile
        private var instance: BunnyGuardianEngine? = null

        fun get(context: Context): BunnyGuardianEngine {
            return instance ?: synchronized(this) {
                instance ?: BunnyGuardianEngine(context.applicationContext).also { instance = it }
            }
        }

        fun isInstagramPackage(pkg: String?): Boolean {
            if (pkg.isNullOrBlank()) return false
            if (pkg == "com.instagram.android" || pkg == "com.instagram.lite" || pkg == "com.instagram.android.beta") {
                return true
            }
            return pkg.startsWith("com.instagram.") &&
                pkg != "com.instagram.barcelona" &&
                !pkg.contains("thread", ignoreCase = true)
        }
    }

    private val appContext = context.applicationContext
    private val store = BunnyStore.get(appContext)
    private val handler = Handler(Looper.getMainLooper())

    private var overlayOwnerContext: Context = appContext
    private var overlays = BunnyOverlayManager(appContext, preferAccessibilityOverlay = false)

    @Volatile
    var activeSourceLabel: String? = null
        private set

    @Volatile
    var lastObservedAppPkg: String? = null
        private set

    private var closeInProgress = false
    private var lastCloseFinishedAt = 0L
    private var breakOverlayActive = false
    private var lastTickAtMs = 0L

    // UsageStatsManager incremental state
    private var lastUsageQueryMs = 0L
    private var usageForegroundPkg: String? = null

    fun attachAccessibilityContext(serviceContext: Context) {
        handler.post {
            overlays.dismissAllNow()
            overlayOwnerContext = serviceContext
            overlays = BunnyOverlayManager(serviceContext, preferAccessibilityOverlay = true)
        }
    }

    fun detachAccessibilityContext() {
        handler.post {
            overlays.dismissAllNow()
            overlayOwnerContext = appContext
            overlays = BunnyOverlayManager(appContext, preferAccessibilityOverlay = false)
        }
    }

    fun hasUsageAccess(): Boolean {
        return try {
            val usm = appContext.getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager ?: return false
            val now = System.currentTimeMillis()
            val stats = usm.queryUsageStats(UsageStatsManager.INTERVAL_DAILY, now - 60_000L, now)
            if (!stats.isNullOrEmpty()) return true
            val events = usm.queryEvents(now - 60_000L, now)
            events.hasNextEvent()
        } catch (_: Exception) {
            false
        }
    }

    fun pollUsageStatsForegroundPkg(): String? {
        val usm = appContext.getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager ?: return null
        val now = System.currentTimeMillis()
        val from = if (lastUsageQueryMs == 0L) now - 300_000L else (lastUsageQueryMs - 500L).coerceAtLeast(0L)
        lastUsageQueryMs = now

        try {
            val events = usm.queryEvents(from, now)
            val ev = UsageEvents.Event()
            while (events.hasNextEvent()) {
                events.getNextEvent(ev)
                val pkg = ev.packageName ?: continue
                if (pkg == appContext.packageName || pkg == "com.android.systemui" || pkg.contains("inputmethod")) {
                    continue
                }
                val isFg = ev.eventType == UsageEvents.Event.MOVE_TO_FOREGROUND ||
                    (Build.VERSION.SDK_INT >= 29 && ev.eventType == UsageEvents.Event.ACTIVITY_RESUMED)
                val isBg = ev.eventType == UsageEvents.Event.MOVE_TO_BACKGROUND ||
                    (Build.VERSION.SDK_INT >= 29 && ev.eventType == UsageEvents.Event.ACTIVITY_PAUSED)

                if (isFg) {
                    usageForegroundPkg = pkg
                } else if (isBg && usageForegroundPkg == pkg) {
                    usageForegroundPkg = null
                }
            }
        } catch (_: Exception) {
            return null
        }
        return usageForegroundPkg
    }

    fun onForegroundUpdate(newSource: String?, pkg: String?, allowOpenRecord: Boolean) {
        if (!pkg.isNullOrBlank()) {
            lastObservedAppPkg = pkg
        }
        val wasActive = activeSourceLabel != null
        activeSourceLabel = newSource

        if (newSource != null) {
            if (!wasActive && allowOpenRecord) {
                store.recordOpen(newSource)
            }
            enforceOrShowBadge()
        } else {
            lastTickAtMs = 0L
            if (wasActive) {
                overlays.hideBadge()
                if (breakOverlayActive) {
                    breakOverlayActive = false
                    overlays.dismissBreakOverlay()
                }
            }
        }
    }

    fun onOneSecondTickFromService(accessibilityAlive: Boolean) {
        // Fallback detection via UsageStatsManager when Accessibility isn't enabled or didn't report a window
        if (!accessibilityAlive || activeSourceLabel == null) {
            val usagePkg = pollUsageStatsForegroundPkg()
            if (usagePkg != null) {
                lastObservedAppPkg = usagePkg
                if (isInstagramPackage(usagePkg)) {
                    if (activeSourceLabel == null) {
                        onForegroundUpdate("Instagram App", usagePkg, allowOpenRecord = true)
                    }
                } else if (!accessibilityAlive && activeSourceLabel != null) {
                    onForegroundUpdate(null, usagePkg, allowOpenRecord = false)
                }
            }
        }

        val source = activeSourceLabel ?: return
        if (closeInProgress || breakOverlayActive) return

        val now = System.currentTimeMillis()
        if (lastTickAtMs != 0L && now - lastTickAtMs < 850L) return
        val delta = if (lastTickAtMs == 0L) 1 else ((now - lastTickAtMs + 400L) / 1000L).toInt().coerceIn(1, 3)
        lastTickAtMs = now

        when (store.recordActiveTick(delta)) {
            BunnyStore.TickOutcome.OVER_LIMIT -> {
                triggerBunnyClose("Daily limit reached ($source)")
            }
            BunnyStore.TickOutcome.BREAK_DUE -> {
                val dur = store.getBreakDurationMinutes() * 60
                val until = store.startBreak(dur)
                showActiveBreakOverlay(dur, until)
            }
            BunnyStore.TickOutcome.ON_BREAK -> {
                val until = store.getActiveBreakUntil()
                if (until > System.currentTimeMillis()) {
                    val rem = ((until - System.currentTimeMillis()) / 1000L).toInt().coerceAtLeast(1)
                    showActiveBreakOverlay(rem, until)
                }
            }
            BunnyStore.TickOutcome.NORMAL -> {
                refreshBadgeVisibility()
            }
        }
    }

    fun onItemsRecorded(ids: List<String>) {
        if (ids.isEmpty() || closeInProgress || breakOverlayActive || store.isOverLimit()) return
        val count = store.recordItems(ids)
        if (activeSourceLabel != null) {
            overlays.showOrUpdateBadge(count)
        }
    }

    fun enforceOrShowBadge() {
        if (store.isOverLimit()) {
            triggerBunnyClose("Daily limit reached")
            return
        }
        val breakUntil = store.getActiveBreakUntil()
        if (breakUntil > System.currentTimeMillis()) {
            val remSec = ((breakUntil - System.currentTimeMillis()) / 1000L).toInt().coerceAtLeast(1)
            showActiveBreakOverlay(remSec, breakUntil)
            return
        }
        refreshBadgeVisibility()
    }

    fun refreshBadgeVisibility() {
        if (activeSourceLabel != null && !closeInProgress && !breakOverlayActive && !store.isOverLimit()) {
            overlays.showOrUpdateBadge(store.getItemCount())
        } else {
            overlays.hideBadge()
        }
    }

    fun triggerBunnyClose(reason: String) {
        if (closeInProgress) return
        if (System.currentTimeMillis() - lastCloseFinishedAt < 1400L) {
            exitInstagramToHome()
            return
        }
        closeInProgress = true
        store.recordBlock(reason)
        overlays.showBunnyClose(
            count = store.getItemCount(),
            previewOnly = false,
            onPawTapped = {
                exitInstagramToHome()
            },
            onFinished = {
                closeInProgress = false
                lastCloseFinishedAt = System.currentTimeMillis()
                // Double-check if user is still stuck inside Instagram/Chrome
                if (activeSourceLabel != null && store.isOverLimit()) {
                    exitInstagramToHome()
                }
            }
        )
    }

    fun exitInstagramToHome() {
        handler.post {
            var usedA11y = false
            val svc = BunnyAccessibilityService.instance
            if (svc != null) {
                usedA11y = svc.performHomeAction()
            }
            // Also fire standard Android Home intent (works with SYSTEM_ALERT_WINDOW even without Accessibility!)
            try {
                val homeIntent = Intent(Intent.ACTION_MAIN).apply {
                    addCategory(Intent.CATEGORY_HOME)
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                appContext.startActivity(homeIntent)
            } catch (_: Exception) {
                if (!usedA11y) {
                    try {
                        val dashIntent = Intent(appContext, MainActivity::class.java).apply {
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                        }
                        appContext.startActivity(dashIntent)
                    } catch (_: Exception) {}
                }
            }
            if (Settings.canDrawOverlays(appContext) || usedA11y) {
                Toast.makeText(appContext, "Daily limit reached — Bunny closed Instagram", Toast.LENGTH_SHORT).show()
            }
        }
    }

    fun showActiveBreakOverlay(durationSec: Int, breakUntilTs: Long) {
        if (breakOverlayActive) return
        breakOverlayActive = true
        overlays.showBreakOverlay(
            durationSeconds = durationSec,
            breakUntilTs = breakUntilTs,
            count = store.getItemCount(),
            previewOnly = false,
            onHoldCancelEarly = {
                store.endBreak(true)
            },
            onFinished = {
                breakOverlayActive = false
                if (store.getActiveBreakUntil() <= System.currentTimeMillis()) {
                    store.endBreak(false)
                }
                refreshBadgeVisibility()
            }
        )
    }

    fun previewBunnyClose() {
        overlays.showBunnyClose(
            count = store.getItemCount(),
            previewOnly = true,
            onPawTapped = {},
            onFinished = { refreshBadgeVisibility() }
        )
    }

    fun previewBreakBunnies(durationSec: Int = 25) {
        overlays.showBreakOverlay(
            durationSeconds = durationSec,
            breakUntilTs = System.currentTimeMillis() + durationSec * 1000L,
            count = store.getItemCount(),
            previewOnly = true,
            onHoldCancelEarly = {},
            onFinished = { refreshBadgeVisibility() }
        )
    }

    fun startBreakNow() {
        val dur = store.getBreakDurationMinutes() * 60
        val until = store.startBreak(dur)
        if (activeSourceLabel != null) {
            showActiveBreakOverlay(dur, until)
        }
    }

    fun cancelBreakEarly() {
        store.endBreak(true)
        breakOverlayActive = false
        overlays.dismissBreakOverlay()
        refreshBadgeVisibility()
    }
}
