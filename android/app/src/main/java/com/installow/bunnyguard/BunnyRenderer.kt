package com.installow.bunnyguard

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

data class BunnyPalette(
    val fur: Int,
    val belly: Int,
    val shadow: Int,
    val outline: Int,
    val innerEar: Int,
    val cheek: Int,
    val nose: Int,
    val scaleX: Float = 1f,
    val scaleY: Float = 1f,
    val showCount: Boolean = false
) {
    companion object {
        val CLASSIC_PINK = BunnyPalette(
            fur = Color.parseColor("#FFFAFC"),
            belly = Color.parseColor("#FFF0F6"),
            shadow = Color.parseColor("#FFE9F2"),
            outline = Color.parseColor("#E686A9"),
            innerEar = Color.parseColor("#FFB4CF"),
            cheek = Color.parseColor("#FF97BD"),
            nose = Color.parseColor("#FF6397"),
            scaleX = 1.0f,
            scaleY = 1.0f,
            showCount = true
        )
        val SKY_BLUE = BunnyPalette(
            fur = Color.parseColor("#EBF6FF"),
            belly = Color.parseColor("#D0EBFF"),
            shadow = Color.parseColor("#DCEEFF"),
            outline = Color.parseColor("#5C9CE6"),
            innerEar = Color.parseColor("#FFD1DC"),
            cheek = Color.parseColor("#FF97BD"),
            nose = Color.parseColor("#FF6397"),
            scaleX = 1.10f,
            scaleY = 0.94f,
            showCount = false
        )
        val PEACH = BunnyPalette(
            fur = Color.parseColor("#FFF5E1"),
            belly = Color.parseColor("#FFE3B8"),
            shadow = Color.parseColor("#FFECD0"),
            outline = Color.parseColor("#E59454"),
            innerEar = Color.parseColor("#FFB8B8"),
            cheek = Color.parseColor("#FF97BD"),
            nose = Color.parseColor("#FF6397"),
            scaleX = 0.88f,
            scaleY = 1.10f,
            showCount = false
        )
        val LAVENDER = BunnyPalette(
            fur = Color.parseColor("#F6EDFF"),
            belly = Color.parseColor("#EAD9FF"),
            shadow = Color.parseColor("#EEE1FF"),
            outline = Color.parseColor("#A374DB"),
            innerEar = Color.parseColor("#FFB5E8"),
            cheek = Color.parseColor("#FF97BD"),
            nose = Color.parseColor("#FF6397"),
            scaleX = 0.80f,
            scaleY = 0.82f,
            showCount = false
        )
    }
}

object BunnyRenderer {

    private val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.FILL
    }
    private val strokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }
    private val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textAlign = Paint.Align.CENTER
        typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    }
    private val rectTmp = RectF()

    fun easeOutBack(t: Float): Float {
        val c1 = 1.70158f
        val c3 = c1 + 1f
        val u = t - 1f
        return 1f + c3 * u * u * u + c1 * u * u
    }

    fun drawFluffyRabbit(
        canvas: Canvas,
        cx: Float,
        cy: Float,
        unitScale: Float,
        dirSign: Int,
        sx: Float,
        sy: Float,
        earLag: Float,
        walkPhase: Float,
        hindKick: Float,
        happyEyes: Boolean,
        sleepingEyes: Boolean,
        breath: Float,
        tailWag: Float,
        armReach: Float,
        clickPress: Float,
        armWave: Float,
        closeTargetX: Float,
        closeTargetY: Float,
        pal: BunnyPalette
    ) {
        val effX = dirSign * sx * pal.scaleX * unitScale
        val effY = sy * pal.scaleY * unitScale
        val strokeW = max(1.5f, 2.2f * unitScale)

        fun tx(dx: Float): Float = cx + dx * effX
        fun ty(dy: Float): Float = cy + dy * effY

        fun oval(dx1: Float, dy1: Float, dx2: Float, dy2: Float, fillColor: Int, outColor: Int? = null, outW: Float = strokeW) {
            val x1 = tx(dx1)
            val y1 = ty(dy1)
            val x2 = tx(dx2)
            val y2 = ty(dy2)
            rectTmp.set(min(x1, x2), min(y1, y2), max(x1, x2), max(y1, y2))
            fillPaint.color = fillColor
            canvas.drawOval(rectTmp, fillPaint)
            if (outColor != null) {
                strokePaint.color = outColor
                strokePaint.strokeWidth = outW
                canvas.drawOval(rectTmp, strokePaint)
            }
        }

        // Soft ground shadow
        val shScale = max(0.48f, 1f - abs(hindKick) * 0.28f)
        oval(-33f * shScale, 44f, 33f * shScale, 55f, Color.argb(120, 232, 200, 212))

        // Multi-puff cotton tail
        val tailBob = hindKick * 4.5f + sin(walkPhase * 2f) * 1.5f
        val tailX = tailWag * 3.8f
        val puffs = arrayOf(
            floatArrayOf(-43f, 18f, 10f),
            floatArrayOf(-36f, 13f, 9f),
            floatArrayOf(-37f, 24f, 9f),
            floatArrayOf(-30f, 19f, 8f)
        )
        for (p in puffs) {
            oval(
                p[0] + tailX - p[2], p[1] + tailBob - p[2],
                p[0] + tailX + p[2], p[1] + tailBob + p[2],
                pal.fur, pal.outline, strokeW * 0.85f
            )
        }
        oval(-42f + tailX, 11f + tailBob, -26f + tailX, 26f + tailBob, pal.fur)

        // Hind legs
        val lHy = 31f - walkPhase * 5.2f + hindKick * 13f
        val rHy = 31f + walkPhase * 5.2f + hindKick * 13f
        val lHx = -21f - hindKick * 6.5f - walkPhase * 2.5f
        val rHx = 19f - hindKick * 4.5f + walkPhase * 2.5f

        oval(lHx - 12f, lHy - 13f, lHx + 11f, lHy + 11f, pal.shadow, pal.outline)
        oval(lHx - 15f, lHy + 5f, lHx + 12f, lHy + 19f, pal.fur, pal.outline)
        if (hindKick > 0.35f) {
            oval(lHx - 9f, lHy + 8f, lHx - 1f, lHy + 15f, pal.innerEar)
        }

        oval(rHx - 12f, rHy - 13f, rHx + 11f, rHy + 11f, pal.shadow, pal.outline)
        oval(rHx - 11f, rHy + 5f, rHx + 16f, rHy + 19f, pal.fur, pal.outline)
        if (hindKick > 0.35f) {
            oval(rHx + 1f, rHy + 8f, rHx + 9f, rHy + 15f, pal.innerEar)
        }

        // Articulated 2-segment floppy ears
        val earSpecs = arrayOf(floatArrayOf(-15f, 1.15f), floatArrayOf(15f, 0.88f))
        for (es in earSpecs) {
            val exBase = es[0]
            val lagMul = es[1]
            val baseTop = -56f + earLag * 0.45f * lagMul
            val tipTop = -91f + earLag * 1.48f * lagMul
            val tipShift = -earLag * 0.55f
            oval(exBase - 10f, baseTop, exBase + 10f, -20f, pal.fur, pal.outline)
            oval(exBase - 9f + tipShift, tipTop, exBase + 9f + tipShift, baseTop + 18f, pal.fur, pal.outline)
            oval(exBase - 4.8f + tipShift * 0.65f, tipTop + 10f, exBase + 4.8f + tipShift * 0.65f, -28f, pal.innerEar)
        }

        // Torso & tummy
        val bw = breath * 1.6f
        val bh = breath * 1.2f
        oval(-30f - bw, -5f - bh, 30f + bw, 44f, pal.fur, pal.outline)
        oval(-19f, 3f, 19f, 39f, pal.belly)
        oval(-14f, -4f, -2f, 10f, pal.fur)
        oval(2f, -4f, 14f, 10f, pal.fur)

        // Back front paw
        val lPy = 14f - walkPhase * 5.8f + hindKick * 3f
        val lPx = -26f - walkPhase * 3.5f - hindKick * 2f
        oval(lPx - 8f, lPy - 8f, lPx + 8f, lPy + 12f, pal.fur, pal.outline)

        // Fluffy head + cheek tufts + top curl
        oval(-29f, -45f, 29f, 5f, pal.fur, pal.outline)
        oval(-32f, -24f, -16f, -4f, pal.fur)
        oval(16f, -24f, 32f, -4f, pal.fur)
        oval(-6f, -50f, 6f, -39f, pal.fur, pal.outline, strokeW * 0.8f)
        oval(-8f, -44f, 8f, -35f, pal.fur)

        // Rosy cheeks
        val blushR = if (happyEyes) 1.5f else 0f
        oval(-22f - blushR, -17f - blushR * 0.5f, -10f + blushR, -9f + blushR * 0.5f, pal.cheek)
        oval(10f - blushR, -17f - blushR * 0.5f, 22f + blushR, -9f + blushR * 0.5f, pal.cheek)

        // Eyes
        val eyeDark = Color.parseColor("#38212E")
        if (happyEyes) {
            strokePaint.color = eyeDark
            strokePaint.strokeWidth = 2.6f * unitScale
            for (ex in floatArrayOf(-11f, 12f)) {
                val x1 = tx(ex - 5.5f)
                val y1 = ty(-25f)
                val x2 = tx(ex + 5.5f)
                val y2 = ty(-17f)
                rectTmp.set(min(x1, x2), min(y1, y2), max(x1, x2), max(y1, y2))
                canvas.drawArc(rectTmp, 200f, 140f, false, strokePaint)
            }
        } else if (sleepingEyes) {
            strokePaint.color = eyeDark
            strokePaint.strokeWidth = 2.4f * unitScale
            for (ex in floatArrayOf(-11f, 12f)) {
                val x1 = tx(ex - 5f)
                val y1 = ty(-24f)
                val x2 = tx(ex + 5f)
                val y2 = ty(-18f)
                rectTmp.set(min(x1, x2), min(y1, y2), max(x1, x2), max(y1, y2))
                canvas.drawArc(rectTmp, 20f, 140f, false, strokePaint)
            }
        } else {
            val eyeR = 4.8f
            for (ex in floatArrayOf(-11f, 12f)) {
                oval(ex - eyeR, -23f - eyeR, ex + eyeR, -23f + eyeR, eyeDark)
                oval(ex - 2.3f, -26f, ex + 0.7f, -23f, Color.WHITE)
                oval(ex + 1.0f, -21.2f, ex + 2.5f, -19.7f, Color.WHITE)
            }
        }

        // Whiskers
        strokePaint.color = Color.parseColor("#D890AB")
        strokePaint.strokeWidth = 1.4f * unitScale
        for (side in floatArrayOf(-1f, 1f)) {
            canvas.drawLine(tx(side * 14f), ty(-15f), tx(side * 28f), ty(-17f), strokePaint)
            canvas.drawLine(tx(side * 14f), ty(-12f), tx(side * 28f), ty(-10.8f), strokePaint)
        }

        // Pink nose
        oval(-3.8f, -17.3f, 4.2f, -12.3f, pal.nose)

        // Cozy 'w' smile
        strokePaint.color = Color.parseColor("#B56582")
        strokePaint.strokeWidth = 2f * unitScale
        for (pair in arrayOf(floatArrayOf(-6.5f, 1f), floatArrayOf(-0.5f, 7f))) {
            val x1 = tx(pair[0])
            val y1 = ty(-14f)
            val x2 = tx(pair[1])
            val y2 = ty(-7f)
            rectTmp.set(min(x1, x2), min(y1, y2), max(x1, x2), max(y1, y2))
            canvas.drawArc(rectTmp, 20f, 140f, false, strokePaint)
        }

        // Right front arm / reaching paw
        if (armReach > 0.06f) {
            val restX = tx(23f)
            val restY = ty(14f + walkPhase * 5.8f + hindKick * 3f)
            val pawTipX = restX + (closeTargetX - restX) * armReach + armWave * 11f * unitScale
            val pawTipY = restY + (closeTargetY - restY) * armReach + clickPress * 5f * unitScale
            val baseX = tx(20f)
            val baseY = ty(12f)

            strokePaint.color = pal.outline
            strokePaint.strokeWidth = 16f * unitScale
            canvas.drawLine(baseX, baseY, pawTipX, pawTipY, strokePaint)

            strokePaint.color = pal.fur
            strokePaint.strokeWidth = 12f * unitScale
            canvas.drawLine(baseX, baseY, pawTipX, pawTipY, strokePaint)

            val padR = 9.5f * unitScale
            rectTmp.set(pawTipX - padR, pawTipY - padR, pawTipX + padR, pawTipY + padR)
            fillPaint.color = pal.fur
            canvas.drawOval(rectTmp, fillPaint)
            strokePaint.color = pal.outline
            strokePaint.strokeWidth = strokeW
            canvas.drawOval(rectTmp, strokePaint)

            fillPaint.color = pal.innerEar
            val inR = 4.5f * unitScale
            canvas.drawOval(pawTipX - inR, pawTipY - 3.5f * unitScale, pawTipX + inR, pawTipY + 4.5f * unitScale, fillPaint)
            val toeR = 1.8f * unitScale
            for (toe in arrayOf(floatArrayOf(-4f, -5f), floatArrayOf(0f, -6f), floatArrayOf(4f, -5f))) {
                canvas.drawCircle(pawTipX + toe[0] * unitScale, pawTipY + toe[1] * unitScale, toeR, fillPaint)
            }
        } else {
            val rPy = 14f + walkPhase * 5.8f + hindKick * 3f
            val rPx = 26f + walkPhase * 3.5f + hindKick * 2f
            oval(rPx - 8f, rPy - 8f, rPx + 8f, rPy + 12f, pal.fur, pal.outline)
        }
    }

    fun drawCountPill(canvas: Canvas, cx: Float, pillY: Float, unitScale: Float, count: Int) {
        val text = count.toString()
        val dp = unitScale
        textPaint.textSize = 13f * dp
        val textW = textPaint.measureText(text)
        val pillW = max(32f * dp, textW + 18f * dp)
        val pillH = 26f * dp
        val left = cx + 36f * dp
        val top = pillY - pillH / 2f
        rectTmp.set(left, top, left + pillW, top + pillH)

        // Subtle shadow
        fillPaint.color = Color.argb(50, 214, 51, 108)
        canvas.drawRoundRect(
            left, top + 3f * dp, left + pillW, top + pillH + 3f * dp,
            pillH / 2f, pillH / 2f, fillPaint
        )

        fillPaint.color = Color.WHITE
        canvas.drawRoundRect(rectTmp, pillH / 2f, pillH / 2f, fillPaint)

        strokePaint.color = Color.parseColor("#FF7AA8")
        strokePaint.strokeWidth = 2f * dp
        canvas.drawRoundRect(rectTmp, pillH / 2f, pillH / 2f, strokePaint)

        textPaint.color = Color.parseColor("#D6336C")
        val fm = textPaint.fontMetrics
        val baseline = rectTmp.centerY() - (fm.ascent + fm.descent) / 2f
        canvas.drawText(text, rectTmp.centerX(), baseline, textPaint)
    }
}
