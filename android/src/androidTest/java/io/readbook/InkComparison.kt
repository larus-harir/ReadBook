package io.readbook

import android.app.Activity
import android.app.Instrumentation
import android.os.Bundle
import android.os.SystemClock
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.common.model.DownloadConditions
import com.google.mlkit.common.model.RemoteModelManager
import com.google.mlkit.vision.digitalink.*
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

// Only installed in the disposable development emulator. No library access.
class InkComparison : Instrumentation() {
    override fun onCreate(arguments: Bundle?) { super.onCreate(arguments); start() }

    private fun build(strokes: JSONArray, timed: Boolean): Ink {
        val ink = Ink.builder()
        for (i in 0 until strokes.length()) {
            val s = Ink.Stroke.builder()
            val points = strokes.getJSONObject(i).getJSONArray("points")
            for (j in 0 until points.length()) {
                val p = points.getJSONObject(j)
                val x = p.getDouble("x").toFloat()
                val y = p.getDouble("y").toFloat()
                s.addPoint(if (timed) Ink.Point.create(x,y,p.getLong("time")) else Ink.Point.create(x,y))
            }
            ink.addStroke(s.build())
        }
        return ink.build()
    }

    override fun onStart() {
        val out = Bundle()
        try {
            val cases = JSONArray(context.assets.open("examples.json").bufferedReader().use { it.readText() })
            val model = DigitalInkRecognitionModel.builder(DigitalInkRecognitionModelIdentifier.fromLanguageTag("ko")!!).build()
            val manager = RemoteModelManager.getInstance()
            Tasks.await(manager.download(model, DownloadConditions.Builder().build()), 150, TimeUnit.SECONDS)
            val client = DigitalInkRecognition.getClient(DigitalInkRecognizerOptions.builder(model).build())
            val results = JSONArray()
            for (i in 0 until cases.length()) {
                val sample = cases.getJSONObject(i)
                val lines = sample.getJSONArray("lines")
                val start = SystemClock.elapsedRealtime()
                val old = Tasks.await(client.recognize(build(sample.getJSONArray("ink"),false)),20,TimeUnit.SECONDS)
                val mid = SystemClock.elapsedRealtime()
                var before = ""
                val words = mutableListOf<String>()
                for (j in 0 until lines.length()) {
                    val line = lines.getJSONObject(j)
                    val area = WritingArea(line.getDouble("width").toFloat(),line.getDouble("height").toFloat())
                    val context = RecognitionContext.builder().setWritingArea(area).setPreContext(before).build()
                    val result = Tasks.await(client.recognize(build(line.getJSONArray("ink"),true),context),20,TimeUnit.SECONDS)
                    val word = result.candidates.firstOrNull()?.text?.trim().orEmpty()
                    words.add(word)
                    before = (before + word + " ").takeLast(20)
                }
                results.put(JSONObject().put("reference",sample.getString("expected"))
                    .put("old",old.candidates.firstOrNull()?.text.orEmpty()).put("basic",words.joinToString("\n"))
                    .put("msOld",mid-start).put("msBasic",SystemClock.elapsedRealtime()-mid))
            }
            client.close()
            out.putString("examples",results.toString())
            finish(Activity.RESULT_OK,out)
        } catch (e: Exception) {
            out.putString("unavailable", "${e.javaClass.simpleName} ${e.cause?.javaClass?.simpleName} ${e.message?.take(140)}")
            finish(Activity.RESULT_CANCELED,out)
        }
    }
}
