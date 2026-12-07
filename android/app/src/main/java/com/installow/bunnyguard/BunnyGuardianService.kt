package com.installow.bunnyguard

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import java.util.Locale

class BunnyGuardianService : Service(), BunnyStore.Listener {

    companion object {
        private const val CHANNEL_ID = "installow_bunny_guardian"
        private const val NOTIF_ID = 1042

        fun start(context: Context) {
            val intent = Intent(context, BunnyGuardianService::class.java)
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(intent)
                } else {
                    context.startService(intent)
                }
            } catch (_: Exception) {
                try {
                    context.startService(intent)
                } catch (_: Exception) {}
            }
        }
    }

    private lateinit var store: BunnyStore
    private lateinit var engine: BunnyGuardianEngine
    private val handler = Handler(Looper.getMainLooper())
    private var lastNotifUpdateMs = 0L
    private var notifTickCounter = 0

    private val ticker = object : Runnable {
        override fun run() {
            val a11ySvc = BunnyAccessibilityService.instance
            val a11yAlive = a11ySvc != null
            if (a11ySvc != null) {
                a11ySvc.pollForegroundAndScan()
            }
            engine.onOneSecondTickFromService(a11yAlive)

            notifTickCounter++
            if (notifTickCounter % 5 == 0) {
                store.getStats() // Keep 12:01 AM rollover fresh
                updateNotification(force = false)
            }
            handler.postDelayed(this, 1000L)
        }
    }

    override fun onCreate() {
        super.onCreate()
        store = BunnyStore.get(this)
        engine = BunnyGuardianEngine.get(this)
        ensureChannel()
        val notif = buildNotification()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(NOTIF_ID, notif)
        }
        store.addListener(this)
        handler.postDelayed(ticker, 1000L)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        updateNotification(force = true)
        return START_STICKY
    }

    override fun onDestroy() {
        handler.removeCallbacks(ticker)
        store.removeListener(this)
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStoreUpdated() {
        handler.post { updateNotification(force = false) }
    }

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (nm.getNotificationChannel(CHANNEL_ID) == null) {
                val ch = NotificationChannel(
                    CHANNEL_ID,
                    "Bunny Guard Background Service",
                    NotificationManager.IMPORTANCE_LOW
                ).apply {
                    description = "Keeps Instagram App & Chrome tracking active in the background."
                    setShowBadge(false)
                }
                nm.createNotificationChannel(ch)
            }
        }
    }

    private fun formatMMSS(sec: Int): String {
        val s = sec.coerceAtLeast(0)
        return String.format(Locale.US, "%02d:%02d", s / 60, s % 60)
    }

    private fun buildNotification(): Notification {
        val stats = store.getStats()
        val used = stats.optInt("usedSeconds", 0)
        val limit = store.getDailyLimitSeconds()
        val items = stats.optInt("itemCount", 0)
        val activeSrc = engine.activeSourceLabel
        val detectorReady = BunnyAccessibilityService.instance != null || engine.hasUsageAccess()

        val title = when {
            !detectorReady -> "Bunny Guard needs Accessibility or Usage Access"
            used >= limit -> "Daily limit reached (${formatMMSS(limit)}) — Bunny Guard active"
            activeSrc != null -> "Watching $activeSrc • ${formatMMSS(used)} / ${formatMMSS(limit)}"
            else -> "Bunny Guard active • ${formatMMSS(used)} / ${formatMMSS(limit)}"
        }
        val text = "$items reels & posts today • Tap to open dashboard"

        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val pi = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(pi)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build()
    }

    private fun updateNotification(force: Boolean) {
        val now = System.currentTimeMillis()
        if (!force && now - lastNotifUpdateMs < 2000L) return
        lastNotifUpdateMs = now
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(NOTIF_ID, buildNotification())
    }
}
