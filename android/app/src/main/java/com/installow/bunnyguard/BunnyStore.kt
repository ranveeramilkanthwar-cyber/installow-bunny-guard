package com.installow.bunnyguard

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import kotlin.math.max
import kotlin.math.min

class BunnyStore private constructor(context: Context) {

    companion object {
        const val DEFAULT_LIMIT_MINUTES = 20
        const val MIN_LIMIT_MINUTES = 1
        const val MAX_LIMIT_MINUTES = 240

        const val DEFAULT_BREAK_MINUTES = 8
        const val MIN_BREAK_MINUTES = 1
        const val MAX_BREAK_MINUTES = 120

        const val DEFAULT_BREAK_DURATION_MINUTES = 2
        const val MIN_BREAK_DURATION_MINUTES = 1
        const val MAX_BREAK_DURATION_MINUTES = 30

        const val MAX_SEEN_IDS = 1200
        const val MAX_RECENT_ITEMS = 40
        const val MAX_EVENTS = 40
        const val MAX_HISTORY_DAYS = 14

        private const val PREFS_NAME = "installow_bunny_guard_prefs"
        private const val KEY_DAILY_STATS = "dailyStats"
        private const val KEY_DAILY_HISTORY = "dailyHistory"
        private const val KEY_LIMIT_MINUTES = "dailyLimitMinutes"
        private const val KEY_BREAK_ENABLED = "breakEnabled"
        private const val KEY_BREAK_INTERVAL = "breakIntervalMinutes"
        private const val KEY_BREAK_DURATION = "breakDurationMinutes"
        private const val KEY_ACTIVE_BREAK_UNTIL = "activeBreakUntil"

        @Volatile
        private var instance: BunnyStore? = null

        fun get(context: Context): BunnyStore {
            return instance ?: synchronized(this) {
                instance ?: BunnyStore(context.applicationContext).also { instance = it }
            }
        }
    }

    interface Listener {
        fun onStoreUpdated()
    }

    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val listeners = LinkedHashSet<Listener>()

    fun addListener(l: Listener) {
        synchronized(listeners) { listeners.add(l) }
    }

    fun removeListener(l: Listener) {
        synchronized(listeners) { listeners.remove(l) }
    }

    private fun notifyListeners() {
        val copy = synchronized(listeners) { listeners.toList() }
        copy.forEach { it.onStoreUpdated() }
    }

    fun getTodayKey(nowMs: Long = System.currentTimeMillis()): String {
        val cal = Calendar.getInstance()
        cal.timeInMillis = nowMs - 60_000L // 12:01 AM reset boundary
        val y = cal.get(Calendar.YEAR)
        val m = cal.get(Calendar.MONTH) + 1
        val d = cal.get(Calendar.DAY_OF_MONTH)
        return String.format(Locale.US, "%04d-%02d-%02d", y, m, d)
    }

    private fun formatClockTime(nowMs: Long = System.currentTimeMillis()): String {
        val sdf = SimpleDateFormat("hh:mm a", Locale.getDefault())
        return sdf.format(Date(nowMs))
    }

    private fun makeFreshStats(dateKey: String): JSONObject {
        return JSONObject().apply {
            put("date", dateKey)
            put("usedSeconds", 0)
            put("secondsSinceBreak", 0)
            put("breaksTaken", 0)
            put("itemCount", 0)
            put("reelsCount", 0)
            put("postsCount", 0)
            put("opensCount", 0)
            put("blockedCount", 0)
            put("igHandle", JSONObject.NULL)
            put("seenIds", JSONArray())
            put("recentItems", JSONArray())
            put("events", JSONArray())
        }
    }

    @Synchronized
    fun getStats(): JSONObject {
        val today = getTodayKey()
        val raw = prefs.getString(KEY_DAILY_STATS, null)
        val stored = if (!raw.isNullOrBlank()) {
            try { JSONObject(raw) } catch (_: Exception) { null }
        } else null

        if (stored == null || stored.optString("date") != today) {
            if (stored != null && stored.optString("date").isNotBlank()) {
                archiveDayToHistory(stored)
            }
            val fresh = makeFreshStats(today)
            saveStatsInternal(fresh)
            return fresh
        }

        if (!stored.has("secondsSinceBreak")) stored.put("secondsSinceBreak", 0)
        if (!stored.has("breaksTaken")) stored.put("breaksTaken", 0)
        if (!stored.has("reelsCount")) stored.put("reelsCount", 0)
        if (!stored.has("postsCount")) stored.put("postsCount", 0)
        if (!stored.has("opensCount")) stored.put("opensCount", 0)
        if (!stored.has("blockedCount")) stored.put("blockedCount", 0)
        if (!stored.has("seenIds")) stored.put("seenIds", JSONArray())
        if (!stored.has("recentItems")) stored.put("recentItems", JSONArray())
        if (!stored.has("events")) stored.put("events", JSONArray())
        return stored
    }

    private fun saveStatsInternal(stats: JSONObject) {
        prefs.edit().putString(KEY_DAILY_STATS, stats.toString()).apply()
    }

    private fun archiveDayToHistory(prevStats: JSONObject) {
        val date = prevStats.optString("date")
        if (date.isBlank()) return
        val history = getHistoryObject()
        history.put(date, JSONObject().apply {
            put("date", date)
            put("usedSeconds", prevStats.optInt("usedSeconds", 0))
            put("itemCount", prevStats.optInt("itemCount", 0))
            put("reelsCount", prevStats.optInt("reelsCount", 0))
            put("postsCount", prevStats.optInt("postsCount", 0))
            put("opensCount", prevStats.optInt("opensCount", 0))
            put("blockedCount", prevStats.optInt("blockedCount", 0))
        })

        val keys = ArrayList<String>()
        val iter = history.keys()
        while (iter.hasNext()) keys.add(iter.next())
        keys.sort()
        while (keys.size > MAX_HISTORY_DAYS) {
            val oldest = keys.removeAt(0)
            history.remove(oldest)
        }
        prefs.edit().putString(KEY_DAILY_HISTORY, history.toString()).apply()
    }

    private fun getHistoryObject(): JSONObject {
        val raw = prefs.getString(KEY_DAILY_HISTORY, null)
        return if (!raw.isNullOrBlank()) {
            try { JSONObject(raw) } catch (_: Exception) { JSONObject() }
        } else JSONObject()
    }

    private fun pushEvent(stats: JSONObject, label: String, kind: String = "info") {
        val events = stats.optJSONArray("events") ?: JSONArray()
        val updated = JSONArray()
        updated.put(JSONObject().apply {
            put("time", formatClockTime())
            put("ts", System.currentTimeMillis())
            put("label", label)
            put("kind", kind)
        })
        val limit = min(MAX_EVENTS - 1, events.length())
        for (i in 0 until limit) {
            updated.put(events.get(i))
        }
        stats.put("events", updated)
    }

    fun getDailyLimitMinutes(): Int {
        val v = prefs.getInt(KEY_LIMIT_MINUTES, DEFAULT_LIMIT_MINUTES)
        return v.coerceIn(MIN_LIMIT_MINUTES, MAX_LIMIT_MINUTES)
    }

    fun getDailyLimitSeconds(): Int = getDailyLimitMinutes() * 60

    @Synchronized
    fun setDailyLimitMinutes(minutes: Int): Int {
        val clamped = minutes.coerceIn(MIN_LIMIT_MINUTES, MAX_LIMIT_MINUTES)
        prefs.edit().putInt(KEY_LIMIT_MINUTES, clamped).apply()
        val stats = getStats()
        pushEvent(stats, "Updated daily limit to $clamped min", "info")
        saveStatsInternal(stats)
        notifyListeners()
        return clamped
    }

    fun isBreakEnabled(): Boolean = prefs.getBoolean(KEY_BREAK_ENABLED, true)

    fun getBreakIntervalMinutes(): Int =
        prefs.getInt(KEY_BREAK_INTERVAL, DEFAULT_BREAK_MINUTES)
            .coerceIn(MIN_BREAK_MINUTES, MAX_BREAK_MINUTES)

    fun getBreakDurationMinutes(): Int =
        prefs.getInt(KEY_BREAK_DURATION, DEFAULT_BREAK_DURATION_MINUTES)
            .coerceIn(MIN_BREAK_DURATION_MINUTES, MAX_BREAK_DURATION_MINUTES)

    @Synchronized
    fun setBreakSettings(enabled: Boolean?, intervalMinutes: Int?, durationMinutes: Int?) {
        val edit = prefs.edit()
        if (enabled != null) edit.putBoolean(KEY_BREAK_ENABLED, enabled)
        if (intervalMinutes != null) {
            edit.putInt(KEY_BREAK_INTERVAL, intervalMinutes.coerceIn(MIN_BREAK_MINUTES, MAX_BREAK_MINUTES))
        }
        if (durationMinutes != null) {
            edit.putInt(KEY_BREAK_DURATION, durationMinutes.coerceIn(MIN_BREAK_DURATION_MINUTES, MAX_BREAK_DURATION_MINUTES))
        }
        edit.apply()

        val curEnabled = isBreakEnabled()
        val curInt = getBreakIntervalMinutes()
        val curDur = getBreakDurationMinutes()
        val stats = getStats()
        pushEvent(
            stats,
            if (curEnabled) "Break schedule set: ${curDur}m break every ${curInt}m" else "Bunny break schedule paused",
            "info"
        )
        saveStatsInternal(stats)
        if (!curEnabled && getActiveBreakUntil() > System.currentTimeMillis()) {
            endBreak(true)
        } else {
            notifyListeners()
        }
    }

    @Synchronized
    fun getActiveBreakUntil(): Long {
        val ts = prefs.getLong(KEY_ACTIVE_BREAK_UNTIL, 0L)
        if (ts <= System.currentTimeMillis()) {
            if (ts != 0L) prefs.edit().remove(KEY_ACTIVE_BREAK_UNTIL).apply()
            return 0L
        }
        return ts
    }

    @Synchronized
    fun startBreak(durationSeconds: Int = getBreakDurationMinutes() * 60): Long {
        val until = System.currentTimeMillis() + max(10, durationSeconds) * 1000L
        prefs.edit().putLong(KEY_ACTIVE_BREAK_UNTIL, until).apply()
        val stats = getStats()
        stats.put("secondsSinceBreak", 0)
        stats.put("breaksTaken", stats.optInt("breaksTaken", 0) + 1)
        val durMin = max(1, (durationSeconds + 30) / 60)
        pushEvent(stats, "Break time! Instagram paused for ${durMin}m while 4 bunnies play", "break")
        saveStatsInternal(stats)
        notifyListeners()
        return until
    }

    @Synchronized
    fun endBreak(cancelledEarly: Boolean) {
        prefs.edit().remove(KEY_ACTIVE_BREAK_UNTIL).apply()
        val stats = getStats()
        pushEvent(
            stats,
            if (cancelledEarly) "Break closed early (3s hold) — Instagram resumed"
            else "Bunny Break finished — Instagram resumed",
            "info"
        )
        saveStatsInternal(stats)
        notifyListeners()
    }

    @Synchronized
    fun isOverLimit(): Boolean {
        val stats = getStats()
        return stats.optInt("usedSeconds", 0) >= getDailyLimitSeconds()
    }

    @Synchronized
    fun getItemCount(): Int {
        return getStats().optInt("itemCount", 0)
    }

    @Synchronized
    fun recordOpen(sourceLabel: String) {
        val stats = getStats()
        stats.put("opensCount", stats.optInt("opensCount", 0) + 1)
        pushEvent(stats, "Opened Instagram ($sourceLabel)", "open")
        saveStatsInternal(stats)
        notifyListeners()
    }

    @Synchronized
    fun recordBlock(reason: String) {
        val stats = getStats()
        stats.put("blockedCount", stats.optInt("blockedCount", 0) + 1)
        pushEvent(stats, "Bunny closed Instagram ($reason)", "block")
        saveStatsInternal(stats)
        notifyListeners()
    }

    @Synchronized
    fun setProfileHandle(handle: String) {
        val clean = handle.trim()
        if (clean.isBlank()) return
        val stats = getStats()
        if (stats.optString("igHandle", "") != clean) {
            stats.put("igHandle", clean)
            saveStatsInternal(stats)
            notifyListeners()
        }
    }

    enum class TickOutcome {
        NORMAL,
        OVER_LIMIT,
        BREAK_DUE,
        ON_BREAK
    }

    @Synchronized
    fun recordActiveTick(deltaSeconds: Int = 1): TickOutcome {
        val stats = getStats()
        val limitSec = getDailyLimitSeconds()
        val used = stats.optInt("usedSeconds", 0)
        if (used >= limitSec) {
            return TickOutcome.OVER_LIMIT
        }
        if (getActiveBreakUntil() > System.currentTimeMillis()) {
            return TickOutcome.ON_BREAK
        }

        val delta = deltaSeconds.coerceIn(1, 3)
        val nextUsed = min(limitSec, used + delta)
        stats.put("usedSeconds", nextUsed)
        if (isBreakEnabled()) {
            stats.put("secondsSinceBreak", stats.optInt("secondsSinceBreak", 0) + delta)
        }
        saveStatsInternal(stats)
        notifyListeners()

        if (nextUsed >= limitSec) {
            return TickOutcome.OVER_LIMIT
        }
        if (isBreakEnabled() && stats.optInt("secondsSinceBreak", 0) >= getBreakIntervalMinutes() * 60) {
            return TickOutcome.BREAK_DUE
        }
        return TickOutcome.NORMAL
    }

    private fun classifyKind(rawId: String): String {
        val lower = rawId.lowercase(Locale.US)
        return if (lower.startsWith("reel:") || lower.startsWith("vid:") || lower.startsWith("reel_blob:")) {
            "reel"
        } else {
            "post"
        }
    }

    @Synchronized
    fun recordItems(ids: List<String>): Int {
        if (ids.isEmpty()) return getItemCount()
        val stats = getStats()
        val seenArr = stats.optJSONArray("seenIds") ?: JSONArray()
        val seenSet = LinkedHashSet<String>(seenArr.length() + ids.size)
        for (i in 0 until seenArr.length()) {
            seenSet.add(seenArr.optString(i))
        }

        val recentArr = stats.optJSONArray("recentItems") ?: JSONArray()
        val newRecent = ArrayList<JSONObject>()
        var added = 0
        var reels = stats.optInt("reelsCount", 0)
        var posts = stats.optInt("postsCount", 0)
        val nowStr = formatClockTime()
        val nowTs = System.currentTimeMillis()

        for (raw in ids) {
            val key = raw.trim()
            if (key.isBlank() || seenSet.contains(key)) continue
            seenSet.add(key)
            val kind = classifyKind(key)
            if (kind == "reel") reels++ else posts++
            newRecent.add(JSONObject().apply {
                put("id", key)
                put("kind", kind)
                put("time", nowStr)
                put("ts", nowTs)
            })
            added++
        }

        if (added > 0) {
            val trimmedSeen = seenSet.toList().takeLast(MAX_SEEN_IDS)
            val outSeen = JSONArray()
            trimmedSeen.forEach { outSeen.put(it) }
            stats.put("seenIds", outSeen)

            val outRecent = JSONArray()
            newRecent.reversed().forEach { if (outRecent.length() < MAX_RECENT_ITEMS) outRecent.put(it) }
            for (i in 0 until recentArr.length()) {
                if (outRecent.length() >= MAX_RECENT_ITEMS) break
                outRecent.put(recentArr.get(i))
            }
            stats.put("recentItems", outRecent)
            stats.put("reelsCount", reels)
            stats.put("postsCount", posts)
            stats.put("itemCount", stats.optInt("itemCount", 0) + added)
            saveStatsInternal(stats)
            notifyListeners()
        }
        return stats.optInt("itemCount", 0)
    }

    @Synchronized
    fun buildDashboardJson(
        accessibilityEnabled: Boolean,
        overlayEnabled: Boolean,
        batteryUnrestricted: Boolean,
        notificationsEnabled: Boolean,
        usageAccessEnabled: Boolean,
        activeTargetLabel: String?,
        lastObservedPkg: String?
    ): String {
        val stats = getStats()
        val limitMins = getDailyLimitMinutes()
        val limitSecs = limitMins * 60
        val breakEnabled = isBreakEnabled()
        val breakIntMins = getBreakIntervalMinutes()
        val breakDurMins = getBreakDurationMinutes()
        val breakUntil = getActiveBreakUntil()
        val onBreak = breakUntil > System.currentTimeMillis()
        val used = stats.optInt("usedSeconds", 0)

        return JSONObject().apply {
            put("stats", stats)
            put("limitMinutes", limitMins)
            put("limitSeconds", limitSecs)
            put("breakEnabled", breakEnabled)
            put("breakIntervalMinutes", breakIntMins)
            put("breakIntervalSeconds", breakIntMins * 60)
            put("breakDurationMinutes", breakDurMins)
            put("breakDurationSeconds", breakDurMins * 60)
            put("onBreak", onBreak)
            put("breakUntilTs", breakUntil)
            put("overLimit", used >= limitSecs)
            put("history", getHistoryObject())
            put("accessibilityEnabled", accessibilityEnabled)
            put("overlayEnabled", overlayEnabled)
            put("batteryUnrestricted", batteryUnrestricted)
            put("notificationsEnabled", notificationsEnabled)
            put("usageAccessEnabled", usageAccessEnabled)
            put("activeTargetLabel", activeTargetLabel ?: "")
            put("lastObservedPkg", lastObservedPkg ?: "")
        }.toString()
    }
}
