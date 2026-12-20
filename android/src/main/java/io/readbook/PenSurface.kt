package io.readbook

import android.content.Context
import android.graphics.*
import android.view.MotionEvent
import android.webkit.WebView
import org.json.JSONArray
import org.json.JSONObject

// The web layer supplies page geometry and owns committed strokes. During a
// stroke Android draws directly from MotionEvent, without a JS round trip.
class PenSurface(context: Context) : WebView(context) {
    var sheet: JSONObject? = null
    private var active: JSONObject? = null
    private var stylus = -1
    private var samples = JSONArray()
    private var scale = 1f
    private var origin = PointF()
    private var clip = RectF()
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { strokeCap = Paint.Cap.ROUND }
    private var buffer: Bitmap? = null
    private var ink: Canvas? = null
    private var previous = PointF()
    private var pressure = 0f
    private var sequence = 0

    fun acknowledge(id: Int) {
        if (id == sequence && active == null) {
            buffer?.eraseColor(Color.TRANSPARENT)
            invalidate()
        }
    }

    override fun dispatchTouchEvent(e: MotionEvent): Boolean {
        val index = e.actionIndex
        val action = e.actionMasked
        if (active == null) {
            val s = sheet ?: return super.dispatchTouchEvent(e)
            val ratio = width / s.getDouble("viewport").toFloat()
            val x = e.getX(index)
            val y = e.getY(index)
            fun px(key: String) = s.getDouble(key).toFloat() * ratio
            clip = RectF(px("left"), px("top"), px("right"), px("bottom"))
            if (!clip.contains(x,y)) return super.dispatchTouchEvent(e)
            if (e.getToolType(index) == MotionEvent.TOOL_TYPE_FINGER && s.optBoolean("penOnly")) return true
            if (action != MotionEvent.ACTION_DOWN && action != MotionEvent.ACTION_POINTER_DOWN ||
                e.getToolType(index) != MotionEvent.TOOL_TYPE_STYLUS) return super.dispatchTouchEvent(e)
            stylus = e.getPointerId(index)
            active = s
            origin = PointF(px("x"), px("y"))
            scale = px("width") / 900f
            samples = JSONArray()
            paint.color = Color.parseColor(s.getString("color"))
            if (buffer?.width != width || buffer?.height != height) {
                buffer = Bitmap.createBitmap(width,height,Bitmap.Config.ARGB_8888)
                ink = Canvas(buffer!!)
            }
            sequence++
            requestUnbufferedDispatch(e)
        }
        val s = active!!
        val i = e.findPointerIndex(stylus)
        if (action == MotionEvent.ACTION_CANCEL || i < 0) {
            active = null
            acknowledge(sequence)
            return true
        }
        fun sample(x: Float,y: Float,force: Float,time: Long) {
            val p = force.coerceIn(.05f,1f)
            val pt = PointF(x.coerceIn(clip.left,clip.right),y.coerceIn(clip.top,clip.bottom))
            if (samples.length() == 0) { previous = pt; pressure = p }
            paint.strokeWidth = scale * s.getDouble("size").toFloat() *
                (if (s.getBoolean("marker")) 1f else .35f + .65f*(p+pressure))
            ink?.drawLine(previous.x,previous.y,pt.x,pt.y,paint)
            ink?.drawPoint(pt.x,pt.y,paint)
            samples.put(JSONObject().put("x",(pt.x-origin.x)/scale).put("y",(pt.y-origin.y)/scale)
                .put("p",p).put("time",time))
            previous = pt
            pressure = p
        }
        for (h in 0 until e.historySize) sample(e.getHistoricalX(i,h),e.getHistoricalY(i,h),e.getHistoricalPressure(i,h),e.getHistoricalEventTime(h))
        sample(e.getX(i),e.getY(i),e.getPressure(i),e.eventTime)
        invalidate()
        if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_POINTER_UP && i == index) {
            active = null
            val id = sequence
            val result = JSONObject().put("id",id).put("page",s.getString("page")).put("points",samples)
                .put("color",s.getString("color")).put("marker",s.getBoolean("marker")).put("width",s.getDouble("size"))
            evaluateJavascript("window.receiveInk?.($result)",null)
            postDelayed({acknowledge(id)},500)
        }
        return true
    }
    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val bitmap = buffer ?: return
        paint.alpha = if ((active ?: sheet)?.optBoolean("marker")==true) 92 else 255
        canvas.save()
        canvas.clipRect(clip)
        canvas.drawBitmap(bitmap,0f,0f,paint)
        canvas.restore()
        paint.alpha = 255
    }
}
