package io.readbook

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.text.InputType
import android.util.Base64
import android.view.View
import android.view.WindowManager
import android.widget.EditText
import android.widget.LinearLayout
import org.json.JSONObject
import java.net.URL
import java.security.KeyStore
import java.util.concurrent.atomic.AtomicBoolean
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.net.ssl.HttpsURLConnection
import kotlin.concurrent.thread

/** Only the native dialog handles the personal Worker credential. No provider key on device. */
class InkRelay(private val activity: Activity, private val reply: (Int, JSONObject) -> Unit) {
    private val prefs = activity.getSharedPreferences("ink-relay", Context.MODE_PRIVATE)
    private val busy = AtomicBoolean()
    private val alias = "readbook.relay.1"
    private val origin = Regex("https://[a-z0-9-]{1,63}\\.[a-z0-9-]{1,63}\\.workers\\.dev")

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        return store.getKey(alias, null) as? SecretKey ?: KeyGenerator.getInstance(
            KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore"
        ).apply {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
    }

    private fun save(host: String, token: String) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        cipher.updateAAD(host.toByteArray())
        val encrypted = cipher.iv + cipher.doFinal(token.toByteArray())
        check(prefs.edit().putString("host",host)
            .putString("access",Base64.encodeToString(encrypted, Base64.NO_WRAP)).commit())
    }

    private fun access(host: String): String {
        val bytes = Base64.decode(prefs.getString("access", "")!!, Base64.NO_WRAP)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128,bytes,0,12))
        cipher.updateAAD(host.toByteArray())
        return String(cipher.doFinal(bytes,12,bytes.size-12), Charsets.UTF_8)
    }

    private fun host() = prefs.getString("host", "").orEmpty()

    private fun configure(id: Int) {
        val url = EditText(activity).apply {
            hint = "https://이름.계정.workers.dev"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            setText(host())
        }
        val token = EditText(activity).apply {
            hint = "중계 서버 접속 코드"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
        }
        val fields = LinearLayout(activity).apply {
            orientation = LinearLayout.VERTICAL
            val pad = (20 * resources.displayMetrics.density).toInt()
            setPadding(pad,0,pad,0)
            addView(url)
            addView(token)
        }
        val builder = AlertDialog.Builder(activity).setTitle("AI 정밀 변환 설정")
            .setMessage("직접 배포한 서버 주소와 접속 코드를 입력하세요. OpenAI API 키는 앱에 입력하지 마세요.")
            .setView(fields).setNegativeButton("취소",null).setPositiveButton("저장",null)
        if (host().isNotEmpty()) builder.setNeutralButton("연결 해제") { _, _ ->
            prefs.edit().clear().apply()
        }
        val dialog = builder.create()
        dialog.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        dialog.setOnDismissListener { reply(id, JSONObject().put("host", host())) }
        dialog.show()
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
            val address = url.text.toString().trim().trimEnd('/')
            val secret = token.text.toString().trim()
            when {
                !origin.matches(address) -> url.error = "개인 Worker의 HTTPS 주소를 입력하세요."
                !secret.matches(Regex("[0-9a-f]{64}")) -> token.error = "64자리 접속 코드를 확인하세요."
                else -> runCatching { save(address, secret) }
                    .onSuccess { dialog.dismiss() }
                    .onFailure { token.error = "기기에 안전하게 저장할 수 없습니다." }
            }
        }
    }

    fun handle(data: JSONObject) {
        val id = data.getInt("id")
        val host = host()
        fun fail(code: Int) = reply(id, JSONObject().put("error",code))
        when (data.getString("type")) {
            "relayStatus" -> return reply(id, JSONObject().put("host", host))
            "relayConfig" -> return configure(id)
        }
        if (!origin.matches(host) || data.optString("host") != host) return fail(401)
        val image = data.getString("image")
        val hint = data.optString("hint")
        if (image.length > 1800000 || hint.length > 3000) return fail(413)
        if (!busy.compareAndSet(false,true)) return fail(429)
        thread(name = "readbook-relay") {
            val result = runCatching {
                val token = runCatching { access(host) }.getOrNull()
                    ?: return@runCatching JSONObject().put("error",401)
                val body = JSONObject().put("image",image).put("hint",hint).toString().toByteArray()
                val conn = URL("$host/transcribe").openConnection() as HttpsURLConnection
                try {
                    conn.instanceFollowRedirects = false
                    conn.connectTimeout = 12000
                    conn.readTimeout = 70000
                    conn.requestMethod = "POST"
                    conn.setRequestProperty("Authorization","Bearer $token")
                    conn.setRequestProperty("Content-Type","application/json")
                    conn.setFixedLengthStreamingMode(body.size)
                    conn.doOutput = true
                    conn.outputStream.use { it.write(body) }
                    if (conn.responseCode != 200) JSONObject().put("error",conn.responseCode)
                    else conn.inputStream.bufferedReader().use { reader ->
                        val chars = CharArray(48000)
                        var size = 0
                        while (size < chars.size) {
                            val n = reader.read(chars, size, chars.size-size)
                            if (n < 0) break
                            size += n
                        }
                        check(size < chars.size)
                        JSONObject(String(chars,0,size))
                    }
                } finally { conn.disconnect() }
            }.getOrElse { JSONObject().put("error",503) }
            busy.set(false)
            activity.runOnUiThread { reply(id,result) }
        }
    }
}
