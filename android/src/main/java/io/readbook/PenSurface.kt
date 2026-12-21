package io.readbook

import android.content.Context
import android.graphics.*
import android.view.MotionEvent
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject

// Ink stays in native coordinates until pen up. Eraser previews are sent at
// most once per frame, and a button transition ends exactly one undo group.
class PenSurface(context: Context) : WebView(context) {
    var sheet: JSONObject? = null
    private var active: JSONObject? = null
    private var stylus = -1
    private var samples = JSONArray()
    private var scale = 1f
    private val origin = PointF()
    private val clip = RectF()
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { strokeCap = Paint.Cap.ROUND }
    private var buffer: Bitmap? = null
    private var ink: Canvas? = null
    private val previous = PointF()
    private var pressure = 0f
    private var sequence = 0
    private var erasing = false
    private var held = false
    private var suppressUntilUp = false
    private var dirty = false
    private var previewPending = false
    // A barrel click can also carry the legacy secondary bit. It is checked
    // only for a stylus ID, never for a mouse or a finger.
    private val buttons = MotionEvent.BUTTON_STYLUS_PRIMARY or
        MotionEvent.BUTTON_STYLUS_SECONDARY or MotionEvent.BUTTON_SECONDARY
    private val cursor = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeWidth = resources.displayMetrics.density * 1.5f
        color = Color.rgb(25,94,83)
    }

    fun acknowledge(id: Int) {
        if (id == sequence && active == null) clearPreview()
    }

    private fun clearPreview() {
        if (!dirty) return
        dirty = false
        buffer?.eraseColor(Color.TRANSPARENT)
        invalidate()
    }

    private fun isPen(kind: Int) = kind == MotionEvent.TOOL_TYPE_STYLUS ||
        kind == MotionEvent.TOOL_TYPE_ERASER

    private fun start(s: JSONObject, erase: Boolean) {
        active = s
        erasing = erase
        samples = JSONArray()
        sequence++
        if (erase) {
            clearPreview()
            return
        }
        paint.color = Color.parseColor(s.getString("color"))
        if (buffer?.width != width || buffer?.height != height) {
            buffer = Bitmap.createBitmap(width,height,Bitmap.Config.ARGB_8888)
            ink = Canvas(buffer!!)
        }
    }

    private fun sample(x: Float, y: Float, force: Float, time: Long) {
        val s = active ?: return
        val p = force.coerceIn(.05f,1f)
        val px = x.coerceIn(clip.left,clip.right)
        val py = y.coerceIn(clip.top,clip.bottom)
        if (!erasing) {
            if (samples.length() == 0) { previous.set(px,py); pressure = p }
            paint.strokeWidth = scale * s.getDouble("size").toFloat() *
                (if (s.getBoolean("marker")) 1f else .35f + .65f*(p+pressure))
            dirty = true
            ink?.drawLine(previous.x,previous.y,px,py,paint)
            ink?.drawPoint(px,py,paint)
        }
        samples.put(JSONObject().put("x",(px-origin.x)/scale).put("y",(py-origin.y)/scale)
            .put("p",p).put("time",time))
        previous.set(px,py)
        pressure = p
    }

    private fun deliver(phase: String) {
        val s = active ?: return
        val id = sequence
        val result = JSONObject().put("id",id).put("page",s.getString("page")).put("points",samples)
            .put("color",s.getString("color")).put("marker",s.getBoolean("marker")).put("width",s.getDouble("size"))
        if (erasing) {
            result.put("erase",phase).put("partial",s.optBoolean("partial"))
                .put("diameter",s.optInt("diameter",24))
        }
        samples = JSONArray()
        evaluateJavascript("window.receiveInk?.($result)",null)
        if (phase != "preview") {
            active = null
            if (!erasing) postDelayed({ acknowledge(id) },500)
            invalidate()
        }
    }

    private fun changeMode(erase: Boolean) {
        val s = active ?: return
        if (erase == erasing) return
        if (samples.length()>0 || erasing) deliver("end")
        start(s,erase)
    }

    // Some pens report generic button events, others only the contact's mask.
    override fun dispatchGenericMotionEvent(e: MotionEvent): Boolean {
        if (e.actionMasked == MotionEvent.ACTION_HOVER_EXIT && active == null) held = false
        if ((e.actionButton and buttons) != 0 && isPen(e.getToolType(e.actionIndex)) &&
            (e.actionMasked == MotionEvent.ACTION_BUTTON_PRESS || e.actionMasked == MotionEvent.ACTION_BUTTON_RELEASE)) {
            held = e.actionMasked == MotionEvent.ACTION_BUTTON_PRESS
            changeMode(held || active?.optBoolean("eraser")==true ||
                e.getToolType(e.actionIndex)==MotionEvent.TOOL_TYPE_ERASER)
            if (active != null) return true
        }
        return super.dispatchGenericMotionEvent(e)
    }

    override fun onWindowFocusChanged(hasWindowFocus: Boolean) {
        if (!hasWindowFocus) held = false
        super.onWindowFocusChanged(hasWindowFocus)
    }

    override fun dispatchTouchEvent(e: MotionEvent): Boolean {
        val index = e.actionIndex
        val action = e.actionMasked
        if (action == MotionEvent.ACTION_DOWN) suppressUntilUp = false
        if (active == null) {
            val s = sheet ?: return super.dispatchTouchEvent(e)
            if ((action != MotionEvent.ACTION_DOWN && action != MotionEvent.ACTION_POINTER_DOWN) ||
                !isPen(e.getToolType(index)) || s.optBoolean("navigate")) {
                // WebView handles finger pan/pinch even when pen-only is enabled.
                return suppressUntilUp || super.dispatchTouchEvent(e)
            }
            val ratio = width / s.getDouble("viewport").toFloat()
            fun px(key: String) = s.getDouble(key).toFloat() * ratio
            clip.set(px("left"), px("top"), px("right"), px("bottom"))
            if (!clip.contains(e.getX(index),e.getY(index))) return super.dispatchTouchEvent(e)
            if (action == MotionEvent.ACTION_POINTER_DOWN) {
                // A palm arrived before the pen. End the web gesture before taking ownership.
                val cancel = MotionEvent.obtain(e)
                cancel.action = MotionEvent.ACTION_CANCEL
                super.dispatchTouchEvent(cancel)
                cancel.recycle()
            }
            stylus = e.getPointerId(index)
            origin.set(px("x"), px("y"))
            scale = px("width") / 900f
            start(s, s.optBoolean("eraser") || held || (e.buttonState and buttons)!=0 ||
                e.getToolType(index)==MotionEvent.TOOL_TYPE_ERASER)
            requestUnbufferedDispatch(e)
        }
        val s = active!!
        val i = e.findPointerIndex(stylus)
        val up = action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_POINTER_UP && i == index
        if (action == MotionEvent.ACTION_CANCEL || i < 0 ||
            (up && android.os.Build.VERSION.SDK_INT >= 33 && e.flags and MotionEvent.FLAG_CANCELED != 0)) {
            if (erasing) deliver("cancel") else { active = null; clearPreview() }
            held = false
            return true
        }
        if ((action==MotionEvent.ACTION_POINTER_DOWN || action==MotionEvent.ACTION_POINTER_UP) && i!=index) return true
        for (h in 0 until e.historySize)
            sample(e.getHistoricalX(i,h),e.getHistoricalY(i,h),e.getHistoricalPressure(i,h),e.getHistoricalEventTime(h))
        // UP often clears buttonState and pressure. Never start a pen dot on release.
        if (!up) changeMode(s.optBoolean("eraser") || held || (e.buttonState and buttons)!=0 ||
            e.getToolType(i)==MotionEvent.TOOL_TYPE_ERASER)
        if (!up || erasing || samples.length()>0)
            sample(e.getX(i),e.getY(i),if (up) pressure else e.getPressure(i),e.eventTime)
        postInvalidateOnAnimation()
        if (up) {
            if (erasing || samples.length()>0) deliver("end") else active = null
            suppressUntilUp = e.pointerCount > 1
            held = false
        } else if (erasing && !previewPending) {
            previewPending = true
            postOnAnimation {
                previewPending = false
                if (active != null && erasing && samples.length()>0) deliver("preview")
            }
        }
        return true
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        if (!dirty && !(erasing && active != null)) return
        canvas.save()
        canvas.clipRect(clip)
        if (erasing && active != null) {
            canvas.drawCircle(previous.x,previous.y,scale*active!!.optInt("diameter",24)/2,cursor)
        } else {
            paint.alpha = if ((active ?: sheet)?.optBoolean("marker")==true) 92 else 255
            buffer?.let { canvas.drawBitmap(it,0f,0f,paint) }
            paint.alpha = 255
        }
        canvas.restore()
    }
}
