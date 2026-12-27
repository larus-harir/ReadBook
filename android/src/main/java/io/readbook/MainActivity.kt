package io.readbook

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.MediaStore
import android.view.WindowInsets
import android.webkit.*
import android.widget.Toast
import androidx.core.content.FileProvider
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.google.mlkit.common.model.DownloadConditions
import com.google.mlkit.common.model.RemoteModelManager
import com.google.mlkit.vision.digitalink.*
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

class MainActivity: Activity() {
    private lateinit var reader: PenSurface
    private val host = "https://appassets.androidplatform.net"
    private var callback: ValueCallback<Array<Uri>>? = null
    private var capture: Uri? = null
    private var export: String? = null
    private var saveId = 0

    private val relay by lazy { InkRelay(this) { id, payload ->
        if (!isDestroyed) reader.evaluateJavascript("window.relayResult?.($id,$payload)", null)
    } }
    private var recognizer: DigitalInkRecognizer? = null

    private fun saved(id: Int, ok: Boolean) {
        if (!isDestroyed) reader.evaluateJavascript("window.savedFile?.($id,$ok)", null)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this)).build()
        reader = PenSurface(this)
        setContentView(reader)
        if (android.os.Build.VERSION.SDK_INT >= 35) {
            reader.setOnApplyWindowInsetsListener { v, insets ->
                val r = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.ime() or WindowInsets.Type.displayCutout())
                val params = v.layoutParams as android.view.ViewGroup.MarginLayoutParams
                params.setMargins(r.left,r.top,r.right,r.bottom)
                v.layoutParams = params
                WindowInsets.CONSUMED
            }
        }
        reader.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        }
        reader.webViewClient = object: WebViewClient(){
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                loader.shouldInterceptRequest(request.url)
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
        }
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            Toast.makeText(this,"Android System WebView를 업데이트하세요.",Toast.LENGTH_LONG).show()
            finish()
            return
        }
        WebViewCompat.addWebMessageListener(reader,"Tablet",setOf(host)) { _, msg, _, main, _ ->
            if (main) runCatching {
                val data = JSONObject(msg.data!!)
                when(data.getString("type")){
                    "bounds" -> reader.sheet = data.optJSONObject("sheet")
                    "painted" -> reader.acknowledge(data.getInt("id"))
                    "recognize" -> recognize(data)
                    "relayConfig", "relayStatus", "transcribe" -> relay.handle(data)
                    "save" -> {
                        val id = data.getInt("id")
                        if (export != null) {
                            saved(id, false)
                            return@runCatching
                        }
                        saveId = id
                        export = data.getString("text")
                        try {
                            startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                                addCategory(Intent.CATEGORY_OPENABLE)
                                type = "application/octet-stream"
                                putExtra(Intent.EXTRA_TITLE,data.getString("name"))
                            },2)
                        } catch (error: Exception) {
                            export = null
                            saved(id, false)
                            throw error
                        }
                    }
                }
            }.onFailure { Toast.makeText(this,"요청을 처리하지 못했습니다.",Toast.LENGTH_LONG).show() }
        }
        reader.webChromeClient = object: WebChromeClient(){
            override fun onShowFileChooser(view: WebView, cb: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                callback?.onReceiveValue(null)
                callback = cb
                capture = null
                val image = params.acceptTypes.any { it.startsWith("image/") }
                val pick = Intent(Intent.ACTION_OPEN_DOCUMENT).apply{
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = if(image) "image/*" else "*/*"
                }
                val chooser = Intent.createChooser(pick,"가져오기")
                if(image){
                    val dir = File(cacheDir,"photos").apply { mkdirs() }
                    val file = File(dir,"capture.jpg")
                    file.delete()
                    capture = FileProvider.getUriForFile(this@MainActivity,"$packageName.photo",file)
                    val camera = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                        putExtra(MediaStore.EXTRA_OUTPUT,capture)
                        addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS,arrayOf(camera))
                }
                startActivityForResult(chooser,1)
                return true
            }
        }
        reader.loadUrl("$host/assets/index.html")
    }

    private fun recognize(data: JSONObject){
        val id = data.getInt("id")
        fun reply(candidates: List<String> = emptyList(), error: String = "") {
            if (isDestroyed) return
            val words = JSONArray(candidates)
            reader.evaluateJavascript("window.inkResult?.($id,$words,${JSONObject.quote(error)})", null)
        }
        val modelId = DigitalInkRecognitionModelIdentifier.fromLanguageTag("ko")
            ?: return reply(error = "model")
        val model = DigitalInkRecognitionModel.builder(modelId).build()
        val input = Ink.builder()
        val strokes = data.getJSONArray("ink")
        for (i in 0 until strokes.length()) {
            val stroke = Ink.Stroke.builder()
            val pts = strokes.getJSONObject(i).getJSONArray("points")
            for (j in 0 until pts.length()) {
                val p = pts.getJSONObject(j)
                val x = p.getDouble("x").toFloat()
                val y = p.getDouble("y").toFloat()
                stroke.addPoint(if (p.has("time")) Ink.Point.create(x, y, p.getLong("time"))
                                else Ink.Point.create(x, y))
            }
            input.addStroke(stroke.build())
        }
        val context = RecognitionContext.builder()
            .setWritingArea(WritingArea(data.getDouble("width").toFloat(), data.getDouble("height").toFloat()))
            .setPreContext(data.optString("before").takeLast(20)).build()
        fun runRecognition() {
            if (isDestroyed) return
            val client = recognizer ?: DigitalInkRecognition
                .getClient(DigitalInkRecognizerOptions.builder(model).build()).also { recognizer = it }
            client.recognize(input.build(), context).addOnSuccessListener { result ->
                reply(result.candidates.map { it.text }.filter { it.isNotBlank() }.distinct().take(3))
            }.addOnFailureListener { reply(error = "recognition") }
        }
        if (recognizer != null) return runRecognition()
        val manager = RemoteModelManager.getInstance()
        manager.isModelDownloaded(model).addOnSuccessListener { ready ->
            if (ready) runRecognition()
            else {
                Toast.makeText(this,"한국어 필기 모델 다운로드 중",Toast.LENGTH_LONG).show()
                manager.download(model,DownloadConditions.Builder().build())
                    .addOnSuccessListener { runRecognition() }.addOnFailureListener { reply(error = "model") }
            }
        }.addOnFailureListener { reply(error = "model") }
    }

    override fun onActivityResult(requestCode:Int,resultCode:Int,data:Intent?){
        super.onActivityResult(requestCode,resultCode,data)
        if(requestCode==1){
            val uri = if(resultCode==RESULT_OK) data?.data ?: capture else null
            callback?.onReceiveValue(uri?.let { arrayOf(it) })
            callback = null
        }else if(requestCode==2){
            val text = export
            export = null
            val id = saveId
            val target = data?.data
            if(resultCode==RESULT_OK && text!=null && target!=null) Thread {
                val ok = runCatching {
                    checkNotNull(contentResolver.openOutputStream(target)).bufferedWriter().use { it.write(text) }
                }.isSuccess
                runOnUiThread {
                    saved(id,ok)
                    Toast.makeText(this,if(ok) "파일 저장 완료" else "저장 실패",Toast.LENGTH_SHORT).show()
                }
            }.start() else saved(id,false)
        }
    }
    override fun onBackPressed(){
        // Dismiss the top dialog without leaving the current note.
        reader.evaluateJavascript(
            """Boolean(document.querySelector("dialog[open]")?.dispatchEvent(new Event("cancel")))"""
        ) { handled ->
            if (handled != "true" && !isDestroyed) {
                if (reader.canGoBack()) reader.goBack() else moveTaskToBack(true)
            }
        }
    }
    override fun onDestroy(){
        recognizer?.close()
        reader.destroy()
        super.onDestroy()
    }
}
