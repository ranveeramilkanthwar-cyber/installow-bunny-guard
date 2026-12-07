package com.installow.bunnyguard

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.random.Random

class BunnyOverlayManager(
    private val context: Context,
    private val preferAccessibilityOverlay: Boolean
) {
    private val wm = context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private val mainHandler = Handler(Looper.getMainLooper())
    private val density = context.resources.displayMetrics.density

    private var badgeView: LogoBadgeView? = null
    private var closeStageView: View? = null
    private var breakStageView: View? = null
    private var lastBadgeCount = -1

    private fun overlayWindowType(): Int? {
        if (Settings.canDrawOverlays(context)) {
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            } else {
                @Suppress("DEPRECATION")
                WindowManager.LayoutParams.TYPE_PHONE
            }
        }
        if (preferAccessibilityOverlay && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            return WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY
        }
        if (preferAccessibilityOverlay) {
            @Suppress("DEPRECATION")
            return WindowManager.LayoutParams.TYPE_SYSTEM_ALERT
        }
        return null
    }

    fun isCloseOrBreakActive(): Boolean = closeStageView != null || breakStageView != null

    fun showOrUpdateBadge(count: Int) {
        mainHandler.post {
            if (isCloseOrBreakActive()) {
                hideBadgeInternal()
                return@post
            }
            val type = overlayWindowType() ?: return@post
            var view = badgeView
            if (view == null) {
                view = LogoBadgeView(context)
                val lp = WindowManager.LayoutParams(
                    WindowManager.LayoutParams.WRAP_CONTENT,
                    WindowManager.LayoutParams.WRAP_CONTENT,
                    type,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                        WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                        WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                    PixelFormat.TRANSLUCENT
                ).apply {
                    gravity = Gravity.TOP or Gravity.START
                    x = (96f * density).toInt()
                    y = (38f * density).toInt()
                }
                try {
                    wm.addView(view, lp)
                    badgeView = view
                } catch (_: Exception) {
                    return@post
                }
            }
            val bumped = lastBadgeCount != -1 && count != lastBadgeCount
            lastBadgeCount = count
            view.setCount(count, bumped)
        }
    }

    fun hideBadge() {
        mainHandler.post { hideBadgeInternal() }
    }

    private fun hideBadgeInternal() {
        badgeView?.let {
            try { wm.removeViewImmediate(it) } catch (_: Exception) {}
        }
        badgeView = null
    }

    fun showBunnyClose(
        count: Int,
        previewOnly: Boolean,
        fallbackHost: FrameLayout? = null,
        onPawTapped: () -> Unit,
        onFinished: () -> Unit
    ) {
        mainHandler.post {
            if (closeStageView != null) return@post
            hideBadgeInternal()

            val stage = BunnyCloseStageView(
                context = context,
                count = count,
                previewOnly = previewOnly,
                onPawTapped = onPawTapped,
                onFinished = {
                    removeStage(closeStageView, fallbackHost)
                    closeStageView = null
                    onFinished()
                }
            )

            val winType = overlayWindowType()
            if (winType != null && fallbackHost == null) {
                val flags = if (previewOnly) {
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                        WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                        WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                } else {
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                        WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                }
                val lp = WindowManager.LayoutParams(
                    WindowManager.LayoutParams.MATCH_PARENT,
                    WindowManager.LayoutParams.MATCH_PARENT,
                    winType,
                    flags,
                    PixelFormat.TRANSLUCENT
                )
                try {
                    wm.addView(stage, lp)
                    closeStageView = stage
                    return@post
                } catch (_: Exception) {}
            }

            if (fallbackHost != null) {
                fallbackHost.addView(
                    stage,
                    FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.MATCH_PARENT,
                        FrameLayout.LayoutParams.MATCH_PARENT
                    )
                )
                closeStageView = stage
            } else {
                onPawTapped()
                onFinished()
            }
        }
    }

    fun showBreakOverlay(
        durationSeconds: Int,
        breakUntilTs: Long,
        count: Int,
        previewOnly: Boolean,
        fallbackHost: FrameLayout? = null,
        onHoldCancelEarly: () -> Unit,
        onFinished: () -> Unit
    ) {
        mainHandler.post {
            if (breakStageView != null) return@post
            hideBadgeInternal()

            val stage = BunnyBreakStageView(
                context = context,
                durationSeconds = durationSeconds,
                breakUntilTs = breakUntilTs,
                count = count,
                previewOnly = previewOnly,
                onHoldCancelEarly = onHoldCancelEarly,
                onFinished = {
                    removeStage(breakStageView, fallbackHost)
                    breakStageView = null
                    onFinished()
                }
            )

            val winType = overlayWindowType()
            if (winType != null && fallbackHost == null) {
                val lp = WindowManager.LayoutParams(
                    WindowManager.LayoutParams.MATCH_PARENT,
                    WindowManager.LayoutParams.MATCH_PARENT,
                    winType,
                    WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                        WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                    PixelFormat.TRANSLUCENT
                )
                try {
                    wm.addView(stage, lp)
                    breakStageView = stage
                    return@post
                } catch (_: Exception) {}
            }

            if (fallbackHost != null) {
                fallbackHost.addView(
                    stage,
                    FrameLayout.LayoutParams(
                        FrameLayout.LayoutParams.MATCH_PARENT,
                        FrameLayout.LayoutParams.MATCH_PARENT
                    )
                )
                breakStageView = stage
            }
        }
    }

    fun dismissBreakOverlay(fallbackHost: FrameLayout? = null) {
        mainHandler.post {
            (breakStageView as? BunnyBreakStageView)?.requestExit()
            if (breakStageView != null && fallbackHost != null) {
                // Let it animate out smoothly
            }
        }
    }

    fun dismissAllNow(fallbackHost: FrameLayout? = null) {
        mainHandler.post {
            hideBadgeInternal()
            removeStage(closeStageView, fallbackHost)
            closeStageView = null
            removeStage(breakStageView, fallbackHost)
            breakStageView = null
        }
    }

    private fun removeStage(view: View?, fallbackHost: FrameLayout?) {
        if (view == null) return
        try {
            if (fallbackHost != null && view.parent === fallbackHost) {
                fallbackHost.removeView(view)
            } else {
                wm.removeViewImmediate(view)
            }
        } catch (_: Exception) {}
    }

    // --- 1. Small Pink Floating Count Badge ---
    private class LogoBadgeView(context: Context) : View(context) {
        private val d = context.resources.displayMetrics.density
        private var count = 0
        private var animScale = 1f
        private val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG)
        private val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            color = Color.WHITE
            strokeWidth = 1.6f * d
        }
        private val txtPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE
            textAlign = Paint.Align.CENTER
            textSize = 11f * d
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        }
        private val rect = RectF()

        fun setCount(newCount: Int, bump: Boolean) {
            count = newCount
            if (bump) {
                animScale = 1.28f
                animate().cancel()
                scaleX = 1.28f
                scaleY = 1.28f
                animate().scaleX(1f).scaleY(1f).setDuration(220).start()
            }
            requestLayout()
            invalidate()
        }

        override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
            val txt = count.toString()
            val w = max((20f * d).toInt(), (txtPaint.measureText(txt) + 12f * d).toInt())
            val h = (20f * d).toInt()
            setMeasuredDimension(w + (4 * d).toInt(), h + (4 * d).toInt())
        }

        override fun onDraw(canvas: Canvas) {
            val pad = 2f * d
            rect.set(pad, pad, width - pad, height - pad)
            bgPaint.shader = LinearGradient(
                rect.left, rect.top, rect.right, rect.bottom,
                Color.parseColor("#FF5F9E"), Color.parseColor("#FF85B3"),
                Shader.TileMode.CLAMP
            )
            val r = rect.height() / 2f
            canvas.drawRoundRect(rect, r, r, bgPaint)
            canvas.drawRoundRect(rect, r, r, borderPaint)

            val fm = txtPaint.fontMetrics
            val y = rect.centerY() - (fm.ascent + fm.descent) / 2f
            canvas.drawText(count.toString(), rect.centerX(), y, txtPaint)
        }
    }

    // --- 2. Bunny Close Stage View ---
    private class BunnyCloseStageView(
        context: Context,
        private val count: Int,
        private val previewOnly: Boolean,
        private val onPawTapped: () -> Unit,
        private val onFinished: () -> Unit
    ) : View(context) {
        private val d = context.resources.displayMetrics.density
        private val unitScale = d * 0.62f
        private val startMs = SystemClock.uptimeMillis()
        private var prevMs = startMs
        private var prevY = 0f
        private var initialized = false
        private var tapped = false
        private var tapAnimStart = 0L
        private var finished = false

        private val tapPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            color = Color.parseColor("#FF5F9E")
        }
        private val bannerPaint = Paint(Paint.ANTI_ALIAS_FLAG)
        private val bannerTextPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#B51D54")
            textSize = 13f * d
            textAlign = Paint.Align.CENTER
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        }
        private val bannerRect = RectF()

        private val tPeek = 650f
        private val tTravel = 1900f
        private val tAim = 520f
        private val tClick = 420f
        private val tBye = 620f

        override fun onDraw(canvas: Canvas) {
            val w = width.toFloat()
            val h = height.toFloat()
            if (w <= 0f || h <= 0f) {
                postInvalidateOnAnimation()
                return
            }

            if (!previewOnly) {
                canvas.drawColor(Color.argb(128, 255, 244, 248))
            }

            val now = SystemClock.uptimeMillis()
            val dt = ((now - prevMs) / 1000f).coerceIn(0.004f, 0.05f)
            prevMs = now
            val elapsed = (now - startMs).toFloat()

            val startX = w * 0.5f
            val startY = h + 95f * d
            val entryY = h - 105f * d
            val targetX = w * 0.5f
            val targetY = 92f * d
            val closeTapX = targetX + 36f * d
            val closeTapY = 38f * d
            if (!initialized) {
                prevY = startY
                initialized = true
            }

            var curX = targetX
            var curY = targetY
            var sx = 1f
            var sy = 1f
            var step = 0f
            var hindKick = 0f
            var armReach = 0f
            var clickPress = 0f
            var armWave = 0f
            var happy = false

            when {
                elapsed <= tPeek -> {
                    val u = elapsed / tPeek
                    curX = startX
                    if (u < 0.55f) {
                        curY = startY + (entryY - startY) * BunnyRenderer.easeOutBack(u / 0.55f)
                    } else {
                        curY = entryY
                        curX = startX + sin(((u - 0.55f) / 0.45f) * PI.toFloat() * 2f) * 5f * d
                    }
                }
                elapsed <= tPeek + tTravel -> {
                    val u = (elapsed - tPeek) / tTravel
                    val numCycles = 4
                    val cycleF = u * numCycles
                    val cIdx = cycleF.toInt().coerceAtMost(numCycles - 1)
                    val cU = cycleF - cIdx
                    val progress: Float
                    var lift = 0f
                    if (cU < 0.38f) {
                        val lw = cU / 0.38f
                        progress = (cIdx + 0.22f * (0.5f - 0.5f * cos(PI.toFloat() * lw))) / numCycles
                        step = sin(lw * PI.toFloat() * 3f)
                        if (lw > 0.72f) {
                            val crouch = (lw - 0.72f) / 0.28f
                            sx = 1f + 0.12f * crouch
                            sy = 1f - 0.11f * crouch
                        }
                    } else {
                        val lj = (cU - 0.38f) / 0.62f
                        progress = (cIdx + 0.22f + 0.78f * (0.5f - 0.5f * cos(PI.toFloat() * lj))) / numCycles
                        val arc = 4f * lj * (1f - lj)
                        lift = 36f * d * arc
                        hindKick = arc
                        sx = if (lj > 0.85f) 1f + 0.12f * ((lj - 0.85f) / 0.15f) else 1f - 0.08f * arc
                        sy = if (lj > 0.85f) 1f - 0.1f * ((lj - 0.85f) / 0.15f) else 1f + 0.1f * arc
                    }
                    curX = startX + (targetX - startX) * progress
                    curY = entryY + (targetY - entryY) * progress - lift
                }
                elapsed <= tPeek + tTravel + tAim -> {
                    val u = (elapsed - tPeek - tTravel) / tAim
                    armReach = 0.5f - 0.5f * cos(PI.toFloat() * u)
                }
                elapsed <= tPeek + tTravel + tAim + tClick -> {
                    val u = (elapsed - tPeek - tTravel - tAim) / tClick
                    armReach = 1f
                    clickPress = sin(min(1f, u * 1.4f) * PI.toFloat()) * 1.4f
                    happy = true
                    if (u >= 0.25f && !tapped) {
                        tapped = true
                        tapAnimStart = now
                        postDelayed({
                            if (!previewOnly) onPawTapped()
                        }, 220)
                    }
                }
                elapsed <= tPeek + tTravel + tAim + tClick + tBye -> {
                    val u = (elapsed - tPeek - tTravel - tAim - tClick) / tBye
                    curY = targetY + u.pow(1.5f) * 185f * d
                    armReach = 1f - u
                    armWave = sin(u * PI.toFloat() * 4f) * (1f - u)
                    happy = true
                }
                else -> {
                    if (!finished) {
                        finished = true
                        post { onFinished() }
                    }
                    return
                }
            }

            val vy = (curY - prevY) / dt
            prevY = curY
            val earLag = (vy * 0.008f).coerceIn(-6f, 6f)

            if (tapped) {
                val tapU = ((now - tapAnimStart) / 450f).coerceIn(0f, 1f)
                if (tapU < 1f) {
                    tapPaint.alpha = ((1f - tapU) * 255).toInt()
                    tapPaint.strokeWidth = 3f * d
                    val radius = (10f + 26f * tapU) * d
                    canvas.drawCircle(closeTapX, closeTapY, radius, tapPaint)
                }
            }

            // Soft message pill during real limit close
            if (!previewOnly) {
                val msg = "Daily limit reached — Bunny closing Instagram"
                val pillW = bannerTextPaint.measureText(msg) + 32f * d
                val pillH = 34f * d
                bannerRect.set((w - pillW) / 2f, h * 0.5f - pillH / 2f, (w + pillW) / 2f, h * 0.5f + pillH / 2f)
                bannerPaint.color = Color.argb(230, 255, 255, 255)
                bannerPaint.style = Paint.Style.FILL
                canvas.drawRoundRect(bannerRect, pillH / 2f, pillH / 2f, bannerPaint)
                bannerPaint.color = Color.parseColor("#FF9EC0")
                bannerPaint.style = Paint.Style.STROKE
                bannerPaint.strokeWidth = 1.5f * d
                canvas.drawRoundRect(bannerRect, pillH / 2f, pillH / 2f, bannerPaint)
                val fm = bannerTextPaint.fontMetrics
                canvas.drawText(msg, bannerRect.centerX(), bannerRect.centerY() - (fm.ascent + fm.descent) / 2f, bannerTextPaint)
            }

            BunnyRenderer.drawFluffyRabbit(
                canvas = canvas,
                cx = curX,
                cy = curY,
                unitScale = unitScale,
                dirSign = 1,
                sx = sx,
                sy = sy,
                earLag = earLag,
                walkPhase = step,
                hindKick = hindKick,
                happyEyes = happy,
                sleepingEyes = false,
                breath = sin(elapsed * 0.004f),
                tailWag = sin(elapsed * 0.008f),
                armReach = armReach,
                clickPress = clickPress,
                armWave = armWave,
                closeTargetX = closeTapX,
                closeTargetY = closeTapY,
                pal = BunnyPalette.CLASSIC_PINK
            )
            BunnyRenderer.drawCountPill(canvas, curX, curY - 6f * d, unitScale, count)

            postInvalidateOnAnimation()
        }
    }

    // --- 3. Four-Bunny Break Roam Stage View ---
    private class BunnyBreakStageView(
        context: Context,
        private val durationSeconds: Int,
        private val breakUntilTs: Long,
        private val count: Int,
        private val previewOnly: Boolean,
        private val onHoldCancelEarly: () -> Unit,
        private val onFinished: () -> Unit
    ) : View(context) {

        private val d = context.resources.displayMetrics.density
        private val unitScale = d * 0.56f
        private val startMs = SystemClock.uptimeMillis()
        private var prevMs = startMs
        private var stopRequested = false
        private var finished = false
        private var actorsInitialized = false
        private var pointerUntilSec = 0f

        private enum class Mode { ENTER, WANDER, FOLLOW, BINKY, NAP, BYE }

        private data class RoamBunny(
            val idx: Int,
            val palette: BunnyPalette,
            var bx: Float = 0f,
            var by: Float = 0f,
            var prevY: Float = 0f,
            var tx: Float = 0f,
            var ty: Float = 0f,
            var facing: Int = 1,
            var mode: Mode = Mode.ENTER,
            var modeUntil: Float = 0.85f
        )

        private val bunnies = listOf(
            RoamBunny(0, BunnyPalette.CLASSIC_PINK, facing = 1),
            RoamBunny(1, BunnyPalette.SKY_BLUE, facing = -1),
            RoamBunny(2, BunnyPalette.PEACH, facing = 1),
            RoamBunny(3, BunnyPalette.LAVENDER, facing = -1)
        )

        // Hold 3s close button geometry (top-right edge)
        private val closeRect = RectF()
        private var holdingClose = false
        private var holdStartMs = 0L
        private var holdCompleted = false
        private val HOLD_MS = 3000f

        private val veilPaint = Paint(Paint.ANTI_ALIAS_FLAG)
        private val pillPaint = Paint(Paint.ANTI_ALIAS_FLAG)
        private val pillStroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            color = Color.parseColor("#FF9EC0")
            strokeWidth = 1.5f * d
        }
        private val pillText = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#B51D54")
            textSize = 12.5f * d
            textAlign = Paint.Align.CENTER
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        }
        private val ringTrackPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            color = Color.parseColor("#FFE0EC")
            strokeWidth = 3.8f * d
        }
        private val ringArcPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            color = Color.parseColor("#FF4D8D")
            strokeWidth = 3.8f * d
            strokeCap = Paint.Cap.ROUND
        }
        private val xTextPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#D6336C")
            textSize = 17f * d
            textAlign = Paint.Align.CENTER
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        }
        private val hintTextPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#B51D54")
            textSize = 10.5f * d
            textAlign = Paint.Align.CENTER
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        }
        private val tmpRect = RectF()

        fun requestExit() {
            stopRequested = true
        }

        @SuppressLint("ClickableViewAccessibility")
        override fun onTouchEvent(event: MotionEvent): Boolean {
            val ex = event.x
            val ey = event.y

            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    val expanded = RectF(
                        closeRect.left - 14f * d, closeRect.top - 14f * d,
                        closeRect.right + 14f * d, closeRect.bottom + 14f * d
                    )
                    if (expanded.contains(ex, ey)) {
                        holdingClose = true
                        holdStartMs = SystemClock.uptimeMillis()
                        return true
                    }
                    steerbunniesToward(ex, ey)
                    return true
                }
                MotionEvent.ACTION_MOVE -> {
                    if (!holdingClose) {
                        steerbunniesToward(ex, ey)
                    }
                    return true
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    holdingClose = false
                    return true
                }
            }
            return true
        }

        private fun steerbunniesToward(x: Float, y: Float) {
            val elapsed = (SystemClock.uptimeMillis() - startMs) / 1000f
            pointerUntilSec = elapsed + 3.2f
            val offs = arrayOf(
                floatArrayOf(-68f * d, 14f * d),
                floatArrayOf(68f * d, 14f * d),
                floatArrayOf(-44f * d, -52f * d),
                floatArrayOf(44f * d, 62f * d)
            )
            val w = width.toFloat().coerceAtLeast(300f)
            val h = height.toFloat().coerceAtLeast(400f)
            bunnies.forEachIndexed { i, b ->
                if (b.mode != Mode.ENTER && b.mode != Mode.BYE) {
                    b.mode = Mode.FOLLOW
                    b.tx = (x + offs[i][0]).coerceIn(60f * d, w - 60f * d)
                    b.ty = (y + offs[i][1]).coerceIn(85f * d, h - 85f * d)
                }
            }
        }

        override fun onDraw(canvas: Canvas) {
            val w = width.toFloat()
            val h = height.toFloat()
            if (w <= 0f || h <= 0f) {
                postInvalidateOnAnimation()
                return
            }

            if (!actorsInitialized) {
                actorsInitialized = true
                bunnies.forEachIndexed { i, b ->
                    val sx = (w * 0.5f + (i - 1.5f) * 65f * d).coerceIn(56f * d, w - 56f * d)
                    b.bx = sx
                    b.by = h + (70f + i * 20f) * d
                    b.prevY = b.by
                    b.tx = sx
                    b.ty = h - (110f + (i % 2) * 35f) * d
                }
            }

            // Soft pastel veil
            canvas.drawColor(if (previewOnly) Color.argb(46, 255, 240, 248) else Color.argb(110, 248, 236, 255))

            val now = SystemClock.uptimeMillis()
            val dt = ((now - prevMs) / 1000f).coerceIn(0.004f, 0.05f)
            prevMs = now
            val elapsed = (now - startMs) / 1000f

            // Check hold 3s progress
            var holdProg = 0f
            if (holdingClose && !holdCompleted) {
                val hEl = (now - holdStartMs).toFloat()
                holdProg = (hEl / HOLD_MS).coerceIn(0f, 1f)
                if (holdProg >= 1f) {
                    holdCompleted = true
                    holdingClose = false
                    stopRequested = true
                    if (!previewOnly) onHoldCancelEarly()
                }
            }

            var allExited = true
            for (b in bunnies) {
                if ((elapsed >= durationSeconds || stopRequested) && b.mode != Mode.BYE) {
                    b.mode = Mode.BYE
                }

                var sx = 1f
                var sy = 1f
                var step = 0f
                var lift = 0f
                var hindKick = 0f
                var happy = false
                var sleeping = false

                when (b.mode) {
                    Mode.ENTER -> {
                        allExited = false
                        val u = min(1f, elapsed / 0.9f)
                        val startY = h + (70f + b.idx * 20f) * d
                        val destY = h - (105f + (b.idx % 2) * 35f) * d
                        b.by = startY + (destY - startY) * BunnyRenderer.easeOutBack(u)
                        if (elapsed >= b.modeUntil) {
                            b.mode = Mode.WANDER
                            b.tx = 60f * d + Random.nextFloat() * max(60f * d, w - 120f * d)
                            b.ty = 90f * d + Random.nextFloat() * max(100f * d, h - 190f * d)
                            b.modeUntil = elapsed + 2.5f + Random.nextFloat() * 2f
                        }
                    }
                    Mode.BYE -> {
                        b.by += dt * (205f + b.idx * 15f) * d
                        happy = true
                        if (b.by <= h + 115f * d) allExited = false
                    }
                    else -> {
                        allExited = false
                        if (elapsed >= b.modeUntil) {
                            if (elapsed < pointerUntilSec) {
                                b.mode = Mode.FOLLOW
                                b.modeUntil = elapsed + 3.0f
                            } else {
                                val r = Random.nextFloat()
                                when {
                                    r < 0.55f -> {
                                        b.mode = Mode.WANDER
                                        b.tx = 60f * d + Random.nextFloat() * max(60f * d, w - 120f * d)
                                        b.ty = 90f * d + Random.nextFloat() * max(100f * d, h - 190f * d)
                                        b.modeUntil = elapsed + 2.6f + Random.nextFloat() * 1.6f
                                    }
                                    r < 0.78f -> {
                                        b.mode = Mode.BINKY
                                        b.modeUntil = elapsed + 1.3f
                                    }
                                    else -> {
                                        b.mode = Mode.NAP
                                        b.modeUntil = elapsed + 2.2f
                                    }
                                }
                            }
                        }

                        val dx = b.tx - b.bx
                        val dy = b.ty - b.by
                        val dist = hypot(dx, dy)
                        if ((b.mode == Mode.FOLLOW || b.mode == Mode.WANDER) && dist > 10f * d) {
                            b.facing = if (dx >= 0f) 1 else -1
                            val speed = (if (b.mode == Mode.FOLLOW) 175f else 118f) * d
                            val move = min(dist, speed * dt)
                            b.bx += (dx / dist) * move
                            b.by += (dy / dist) * move
                            val hc = ((elapsed + b.idx * 0.25f) * 1.9f) % 1f
                            if (hc < 0.35f) {
                                step = sin((hc / 0.35f) * PI.toFloat() * 2f)
                            } else {
                                val lj = (hc - 0.35f) / 0.65f
                                val arc = 4f * lj * (1f - lj)
                                lift = 24f * d * arc
                                hindKick = arc
                                sx = 1f - 0.07f * arc
                                sy = 1f + 0.09f * arc
                            }
                        } else if (b.mode == Mode.BINKY) {
                            val u = 1f - max(0f, (b.modeUntil - elapsed) / 1.3f)
                            val arc = 4f * u * (1f - u)
                            lift = 32f * d * arc
                            hindKick = arc
                            happy = true
                        } else if (b.mode == Mode.NAP) {
                            sx = 1.12f
                            sy = 0.88f
                            sleeping = true
                        }
                    }
                }

                val drawY = b.by - lift
                val vy = (drawY - b.prevY) / dt
                b.prevY = drawY
                val earLag = (vy * 0.008f).coerceIn(-6f, 6f)

                BunnyRenderer.drawFluffyRabbit(
                    canvas = canvas,
                    cx = b.bx,
                    cy = drawY,
                    unitScale = unitScale,
                    dirSign = b.facing,
                    sx = sx,
                    sy = sy,
                    earLag = earLag,
                    walkPhase = step,
                    hindKick = hindKick,
                    happyEyes = happy,
                    sleepingEyes = sleeping,
                    breath = sin(elapsed * 2.5f + b.idx),
                    tailWag = sin(elapsed * 6f + b.idx),
                    armReach = 0f,
                    clickPress = 0f,
                    armWave = 0f,
                    closeTargetX = 0f,
                    closeTargetY = 0f,
                    pal = b.palette
                )
                if (b.palette.showCount) {
                    BunnyRenderer.drawCountPill(canvas, b.bx, drawY - 4f * d, unitScale, count)
                }
            }

            // Draw Break countdown pill + Hold 3s close button on right center
            val remSec = if (previewOnly) {
                max(0, kotlin.math.ceil((durationSeconds - elapsed).toDouble()).toInt())
            } else {
                max(0, kotlin.math.ceil((breakUntilTs - System.currentTimeMillis()) / 1000.0).toInt())
            }
            val mm = (remSec / 60).toString().padStart(2, '0')
            val ss = (remSec % 60).toString().padStart(2, '0')
            val bannerStr = if (previewOnly) "Preview • $mm:$ss" else "Break • $mm:$ss"
            val bw = pillText.measureText(bannerStr) + 28f * d
            val bh = 30f * d
            val bRight = w - 16f * d
            val bTop = h * 0.5f - 78f * d
            tmpRect.set(bRight - bw, bTop, bRight, bTop + bh)
            pillPaint.color = Color.argb(215, 255, 255, 255)
            canvas.drawRoundRect(tmpRect, bh / 2f, bh / 2f, pillPaint)
            canvas.drawRoundRect(tmpRect, bh / 2f, bh / 2f, pillStroke)
            val bfm = pillText.fontMetrics
            canvas.drawText(bannerStr, tmpRect.centerX(), tmpRect.centerY() - (bfm.ascent + bfm.descent) / 2f, pillText)

            // Hold 3s circle button
            val btnSize = 48f * d
            val cx = w - 42f * d
            val cy = h * 0.5f
            closeRect.set(cx - btnSize / 2f, cy - btnSize / 2f, cx + btnSize / 2f, cy + btnSize / 2f)
            pillPaint.color = Color.argb(240, 255, 255, 255)
            canvas.drawOval(closeRect, pillPaint)
            canvas.drawOval(closeRect, ringTrackPaint)
            if (holdProg > 0f) {
                canvas.drawArc(closeRect, -90f, 360f * holdProg, false, ringArcPaint)
            }
            val xfm = xTextPaint.fontMetrics
            canvas.drawText("✕", closeRect.centerX(), closeRect.centerY() - (xfm.ascent + xfm.descent) / 2f, xTextPaint)

            val hintTxt = if (holdingClose) {
                val leftSec = max(1, kotlin.math.ceil(((HOLD_MS - (now - holdStartMs)) / 1000f).toDouble()).toInt())
                "${leftSec}s..."
            } else {
                "Hold 3s"
            }
            val hw = hintTextPaint.measureText(hintTxt) + 14f * d
            val hh = 18f * d
            tmpRect.set(cx - hw / 2f, closeRect.bottom + 6f * d, cx + hw / 2f, closeRect.bottom + 6f * d + hh)
            pillPaint.color = Color.argb(230, 255, 255, 255)
            canvas.drawRoundRect(tmpRect, hh / 2f, hh / 2f, pillPaint)
            val hfm = hintTextPaint.fontMetrics
            canvas.drawText(hintTxt, tmpRect.centerX(), tmpRect.centerY() - (hfm.ascent + hfm.descent) / 2f, hintTextPaint)

            if (allExited) {
                if (!finished) {
                    finished = true
                    post { onFinished() }
                }
                return
            }
            postInvalidateOnAnimation()
        }
    }
}
