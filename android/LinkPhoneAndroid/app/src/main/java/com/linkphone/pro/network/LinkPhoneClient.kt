package com.linkphone.pro.network

import android.os.Build
import android.os.Handler
import android.os.Looper
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.TimeUnit

data class ControlInputPayload(
    val action: String,
    val x: Float,
    val y: Float,
    val x1: Float,
    val y1: Float,
    val x2: Float,
    val y2: Float,
    val text: String?,
    val key: String?,
    val phoneNumber: String?
)

object LinkPhoneClient {
    private val http = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .pingInterval(20, TimeUnit.SECONDS)
        .build()

    private val mainHandler = Handler(Looper.getMainLooper())

    @Volatile var serverBaseUrl: String = ""
    @Volatile var deviceToken: String = ""
    @Volatile var deviceId: String = ""
    @Volatile private var manualDisconnect: Boolean = false
    private var webSocket: WebSocket? = null

    interface Listener {
        fun onConnected()
        fun onDisconnected(reason: String)
        fun onRemoteInput(payload: ControlInputPayload)
        fun onStartMirrorRequested(resolution: String, fps: Int)
        fun onStopMirrorRequested()
    }

    var listener: Listener? = null

    suspend fun confirmPairing(
        baseUrl: String,
        code: String,
        batteryLevel: Int?,
        isCharging: Boolean,
        remoteAuthorized: Boolean,
        mirrorAuthorized: Boolean,
        notifyAuthorized: Boolean
    ): Result<Pair<String, String>> = withContext(Dispatchers.IO) {
        runCatching {
            val cleanBase = baseUrl.trimEnd('/')
            val bodyJson = JSONObject().apply {
                put("code", code)
                put("confirmed", true)
                put("deviceName", "${Build.MANUFACTURER} ${Build.MODEL}")
                put("model", Build.MODEL)
                put("androidVersion", "Android ${Build.VERSION.RELEASE}")
                put("connectionType", "Android Native WS")
                if (batteryLevel != null) put("batteryLevel", batteryLevel)
                put("isCharging", isCharging)
                put("remoteControlAuthorized", remoteAuthorized)
                put("screenMirrorAuthorized", mirrorAuthorized)
                put("notificationsAuthorized", notifyAuthorized)
            }
            val request = Request.Builder()
                .url("$cleanBase/api/pairing/confirm")
                .post(bodyJson.toString().toRequestBody("application/json".toMediaType()))
                .build()

            http.newCall(request).execute().use { resp ->
                val raw = resp.body?.string().orEmpty()
                val json = JSONObject(raw)
                if (!resp.isSuccessful) {
                    throw IllegalStateException(json.optString("error", "Pairing failed (${resp.code})"))
                }
                val token = json.getString("deviceToken")
                val id = json.getJSONObject("device").getString("id")
                serverBaseUrl = cleanBase
                deviceToken = token
                deviceId = id
                manualDisconnect = false
                Pair(id, token)
            }
        }
    }

    fun connectWebSocket() {
        if (serverBaseUrl.isEmpty() || deviceToken.isEmpty() || manualDisconnect) return
        webSocket?.close(1000, "Reconnect")
        val wsBase = serverBaseUrl
            .replace("https://", "wss://")
            .replace("http://", "ws://")
        val request = Request.Builder()
            .url("$wsBase/ws?token=$deviceToken")
            .build()

        webSocket = http.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                listener?.onConnected()
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                val json = runCatching { JSONObject(text) }.getOrNull() ?: return
                when (json.optString("type")) {
                    "control:input" -> listener?.onRemoteInput(
                        ControlInputPayload(
                            action = json.optString("action"),
                            x = json.optDouble("x", 0.5).toFloat(),
                            y = json.optDouble("y", 0.5).toFloat(),
                            x1 = json.optDouble("x1", 0.5).toFloat(),
                            y1 = json.optDouble("y1", 0.5).toFloat(),
                            x2 = json.optDouble("x2", 0.5).toFloat(),
                            y2 = json.optDouble("y2", 0.5).toFloat(),
                            text = if (json.has("text")) json.optString("text") else null,
                            key = if (json.has("key")) json.optString("key") else null,
                            phoneNumber = if (json.has("phoneNumber")) json.optString("phoneNumber") else null
                        )
                    )
                    "screen:request_start" -> listener?.onStartMirrorRequested(
                        json.optString("resolution", "720p"),
                        json.optInt("fps", 30)
                    )
                    "screen:request_stop" -> listener?.onStopMirrorRequested()
                    "session:revoked" -> {
                        manualDisconnect = true
                        deviceToken = ""
                        listener?.onDisconnected("Disconnected by desktop user")
                    }
                }
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                listener?.onDisconnected(reason)
                if (!manualDisconnect && deviceToken.isNotEmpty()) {
                    mainHandler.postDelayed({ connectWebSocket() }, 2500)
                }
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                listener?.onDisconnected(t.message ?: "WebSocket connection failed")
                if (!manualDisconnect && deviceToken.isNotEmpty()) {
                    mainHandler.postDelayed({ connectWebSocket() }, 2500)
                }
            }
        })
    }

    fun sendJson(payload: JSONObject) {
        webSocket?.send(payload.toString())
    }

    fun disconnect() {
        manualDisconnect = true
        webSocket?.close(1000, "User disconnected")
        webSocket = null
        deviceToken = ""
        deviceId = ""
    }
}
