package com.installow.bunnyguard

import android.Manifest
import android.accessibilityservice.AccessibilityServiceInfo
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.view.accessibility.AccessibilityManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject

class MainActivity : AppCompatActivity(), BunnyStore.Listener {

    companion object {
        private const val REQ_POST_NOTIF = 1001
    }

    private lateinit var store: BunnyStore
    private lateinit var engine: BunnyGuardianEngine
    private lateinit var webView: WebView
    private lateinit var previewHost: FrameLayout
    private lateinit var localOverlays: BunnyOverlayManager
    private val mainHandler = Handler(Looper.getMainLooper())
    private var pageLoaded = false
    private var initialPromptShown = false

    private val refreshRunnable = object : Runnable {
        override fun run() {
            pushStateToWebView()
            mainHandler.postDelayed(this, 1000L)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = BunnyStore.get(this)
        engine = BunnyGuardianEngine.get(this)
        localOverlays = BunnyOverlayManager(this, preferAccessibilityOverlay = false)

        val root = FrameLayout(this)
        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.useWideViewPort = true
            settings.loadWithOverviewMode = true
            webViewClient = object : WebViewClient() {
                override fun onPageFinished(view: WebView?, url: String?) {
                    pageLoaded = true
                    pushStateToWebView()
                }
            }
            addJavascriptInterface(WebAppBridge(), "AndroidBridge")
        }
        previewHost = FrameLayout(this)

        root.addView(
            webView,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        root.addView(
            previewHost,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        setContentView(root)
        webView.loadUrl("file:///android_asset/dashboard.html")

        BunnyGuardianService.start(this)
        requestNotificationsIfNeeded(autoPrompt = true)
    }

    override fun onResume() {
        super.onResume()
        BunnyGuardianService.start(this)
        store.addListener(this)
        pushStateToWebView()
        mainHandler.postDelayed(refreshRunnable, 1000L)

        if (!initialPromptShown) {
            initialPromptShown = true
            mainHandler.postDelayed({ maybeShowStartupPermissionPrompt() }, 650L)
        }
    }

    override fun onPause() {
        mainHandler.removeCallbacks(refreshRunnable)
        store.removeListener(this)
        super.onPause()
    }

    override fun onDestroy() {
        localOverlays.dismissAllNow(previewHost)
        super.onDestroy()
    }

    override fun onStoreUpdated() {
        mainHandler.post { pushStateToWebView() }
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQ_POST_NOTIF) {
            BunnyGuardianService.start(this)
            pushStateToWebView()
        }
    }

    private fun isAccessibilityEnabled(): Boolean {
        if (BunnyAccessibilityService.instance != null) return true
        val am = getSystemService(Context.ACCESSIBILITY_SERVICE) as AccessibilityManager
        val enabled = am.getEnabledAccessibilityServiceList(AccessibilityServiceInfo.FEEDBACK_ALL_MASK)
        return enabled.any { it.resolveInfo.serviceInfo.packageName == packageName }
    }

    private fun isOverlayEnabled(): Boolean = Settings.canDrawOverlays(this)

    private fun isBatteryUnrestricted(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        return pm.isIgnoringBatteryOptimizations(packageName)
    }

    private fun isNotificationsEnabled(): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) return false
        }
        return NotificationManagerCompat.from(this).areNotificationsEnabled()
    }

    private fun isUsageAccessEnabled(): Boolean = engine.hasUsageAccess()

    private fun requestNotificationsIfNeeded(autoPrompt: Boolean) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                if (autoPrompt || ActivityCompat.shouldShowRequestPermissionRationale(this, Manifest.permission.POST_NOTIFICATIONS)) {
                    ActivityCompat.requestPermissions(
                        this,
                        arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                        REQ_POST_NOTIF
                    )
                    return
                }
            }
        }
        if (!autoPrompt && !NotificationManagerCompat.from(this).areNotificationsEnabled()) {
            val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
            } else {
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))
            }
            startActivity(intent)
        }
    }

    @SuppressLint("BatteryLife")
    private fun requestIgnoreBatteryOptimizations() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return
        try {
            startActivity(
                Intent(
                    Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    Uri.parse("package:$packageName")
                )
            )
        } catch (_: Exception) {
            try {
                startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
            } catch (_: Exception) {}
        }
    }

    private fun requestOverlayPermission() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                startActivity(
                    Intent(
                        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:$packageName")
                    )
                )
            } catch (_: Exception) {
                startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION))
            }
        }
    }

    private fun requestUsageAccessPermission() {
        try {
            startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS))
        } catch (_: Exception) {}
    }

    private fun requestAccessibilityPermission() {
        try {
            startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
        } catch (_: Exception) {}
    }

    private fun grantNextMissingPermission() {
        when {
            !isNotificationsEnabled() -> requestNotificationsIfNeeded(autoPrompt = false)
            !isOverlayEnabled() -> requestOverlayPermission()
            !isBatteryUnrestricted() -> requestIgnoreBatteryOptimizations()
            !isUsageAccessEnabled() -> requestUsageAccessPermission()
            !isAccessibilityEnabled() -> requestAccessibilityPermission()
            else -> Toast.makeText(this, "All permissions are enabled!", Toast.LENGTH_SHORT).show()
        }
    }

    private fun maybeShowStartupPermissionPrompt() {
        if (isFinishing || isDestroyed) return
        if (isAccessibilityEnabled() && isOverlayEnabled() && isBatteryUnrestricted() && isUsageAccessEnabled()) return

        val missing = ArrayList<String>()
        if (!isOverlayEnabled()) missing.add("• Display Over Other Apps (show bunny & count badge over Instagram)")
        if (!isBatteryUnrestricted()) missing.add("• Unrestricted Background (prevent phone from killing Bunny Guard)")
        if (!isUsageAccessEnabled()) missing.add("• Usage Access (reliable Instagram app detection & closing)")
        if (!isAccessibilityEnabled()) missing.add("• Accessibility Guard (count Reels & Posts + Chrome support)")

        if (missing.isEmpty()) return

        AlertDialog.Builder(this)
            .setTitle("Enable Bunny Guard Permissions")
            .setMessage(
                "To track time, count Reels & Posts, and close Instagram automatically on your phone, please allow:\n\n" +
                    missing.joinToString("\n")
            )
            .setPositiveButton("Allow Next Permission") { _, _ ->
                grantNextMissingPermission()
            }
            .setNegativeButton("Later", null)
            .show()
    }

    private fun pushStateToWebView() {
        if (!pageLoaded) return
        val json = store.buildDashboardJson(
            accessibilityEnabled = isAccessibilityEnabled(),
            overlayEnabled = isOverlayEnabled(),
            batteryUnrestricted = isBatteryUnrestricted(),
            notificationsEnabled = isNotificationsEnabled(),
            usageAccessEnabled = isUsageAccessEnabled(),
            activeTargetLabel = engine.activeSourceLabel,
            lastObservedPkg = engine.lastObservedAppPkg
        )
        val escaped = JSONObject.quote(json)
        webView.evaluateJavascript("window.__onAndroidState && window.__onAndroidState($escaped);", null)
    }

    private fun openInstagramApp() {
        val candidates = listOf("com.instagram.android", "com.instagram.lite", "com.instagram.android.beta")
        for (pkg in candidates) {
            val launch = packageManager.getLaunchIntentForPackage(pkg)
            if (launch != null) {
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(launch)
                return
            }
        }
        openInstagramInChrome()
    }

    private fun openInstagramInChrome() {
        val igUri = Uri.parse("https://www.instagram.com/")
        val chromeIntent = Intent(Intent.ACTION_VIEW, igUri).apply {
            setPackage("com.android.chrome")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            startActivity(chromeIntent)
        } catch (_: ActivityNotFoundException) {
            try {
                startActivity(Intent(Intent.ACTION_VIEW, igUri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            } catch (_: Exception) {
                Toast.makeText(this, "No browser found to open Instagram", Toast.LENGTH_SHORT).show()
            }
        }
    }

    inner class WebAppBridge {
        @JavascriptInterface
        fun getState(): String {
            return store.buildDashboardJson(
                accessibilityEnabled = isAccessibilityEnabled(),
                overlayEnabled = isOverlayEnabled(),
                batteryUnrestricted = isBatteryUnrestricted(),
                notificationsEnabled = isNotificationsEnabled(),
                usageAccessEnabled = isUsageAccessEnabled(),
                activeTargetLabel = engine.activeSourceLabel,
                lastObservedPkg = engine.lastObservedAppPkg
            )
        }

        @JavascriptInterface
        fun setDailyLimit(minutes: Int): String {
            val saved = store.setDailyLimitMinutes(minutes)
            engine.enforceOrShowBadge()
            return JSONObject().apply {
                put("ok", true)
                put("limitMinutes", saved)
                put("limitSeconds", saved * 60)
            }.toString()
        }

        @JavascriptInterface
        fun setBreakSettings(enabled: Boolean, intervalMinutes: Int, durationMinutes: Int): String {
            store.setBreakSettings(enabled, intervalMinutes, durationMinutes)
            engine.enforceOrShowBadge()
            return JSONObject().apply {
                put("ok", true)
                put("breakEnabled", store.isBreakEnabled())
                put("breakIntervalMinutes", store.getBreakIntervalMinutes())
                put("breakDurationMinutes", store.getBreakDurationMinutes())
            }.toString()
        }

        @JavascriptInterface
        fun previewBunny() {
            mainHandler.post {
                if (isOverlayEnabled() || BunnyAccessibilityService.instance != null) {
                    engine.previewBunnyClose()
                } else {
                    localOverlays.showBunnyClose(
                        count = store.getItemCount(),
                        previewOnly = true,
                        fallbackHost = previewHost,
                        onPawTapped = {},
                        onFinished = {}
                    )
                }
            }
        }

        @JavascriptInterface
        fun previewBreak(durationSeconds: Int) {
            mainHandler.post {
                val dur = durationSeconds.coerceIn(10, 120)
                if (isOverlayEnabled() || BunnyAccessibilityService.instance != null) {
                    engine.previewBreakBunnies(dur)
                } else {
                    localOverlays.showBreakOverlay(
                        durationSeconds = dur,
                        breakUntilTs = System.currentTimeMillis() + dur * 1000L,
                        count = store.getItemCount(),
                        previewOnly = true,
                        fallbackHost = previewHost,
                        onHoldCancelEarly = {},
                        onFinished = {}
                    )
                }
            }
        }

        @JavascriptInterface
        fun startBreakNow() {
            mainHandler.post {
                if (isOverlayEnabled() || BunnyAccessibilityService.instance != null) {
                    engine.startBreakNow()
                } else {
                    val dur = store.getBreakDurationMinutes() * 60
                    val until = store.startBreak(dur)
                    localOverlays.showBreakOverlay(
                        durationSeconds = dur,
                        breakUntilTs = until,
                        count = store.getItemCount(),
                        previewOnly = false,
                        fallbackHost = previewHost,
                        onHoldCancelEarly = { store.endBreak(true) },
                        onFinished = {
                            if (store.getActiveBreakUntil() <= System.currentTimeMillis()) {
                                store.endBreak(false)
                            }
                        }
                    )
                }
                pushStateToWebView()
            }
        }

        @JavascriptInterface
        fun cancelBreakEarly() {
            mainHandler.post {
                engine.cancelBreakEarly()
                localOverlays.dismissBreakOverlay(previewHost)
                pushStateToWebView()
            }
        }

        @JavascriptInterface
        fun openInstagramAppAction() {
            mainHandler.post { openInstagramApp() }
        }

        @JavascriptInterface
        fun openInstagramChromeAction() {
            mainHandler.post { openInstagramInChrome() }
        }

        @JavascriptInterface
        fun openAccessibilitySettings() {
            mainHandler.post { requestAccessibilityPermission() }
        }

        @JavascriptInterface
        fun openOverlaySettings() {
            mainHandler.post { requestOverlayPermission() }
        }

        @JavascriptInterface
        fun openBatterySettings() {
            mainHandler.post { requestIgnoreBatteryOptimizations() }
        }

        @JavascriptInterface
        fun openUsageAccessSettings() {
            mainHandler.post { requestUsageAccessPermission() }
        }

        @JavascriptInterface
        fun requestNotificationPermission() {
            mainHandler.post { requestNotificationsIfNeeded(autoPrompt = false) }
        }

        @JavascriptInterface
        fun grantNextPermission() {
            mainHandler.post { grantNextMissingPermission() }
        }

        @JavascriptInterface
        fun openAppInfoSettings() {
            mainHandler.post {
                startActivity(
                    Intent(
                        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:$packageName")
                    )
                )
            }
        }
    }
}
