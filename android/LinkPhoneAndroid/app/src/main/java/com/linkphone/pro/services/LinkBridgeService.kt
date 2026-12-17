package com.linkphone.pro.services

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import com.linkphone.pro.network.ControlInputPayload
import com.linkphone.pro.network.LinkPhoneClient
import com.linkphone.pro.ui.MainActivity
import org.json.JSONObject

/**
 * Foreground service that maintains the WebSocket connection, battery telemetry, and remote control
 * listeners even when the user leaves LinkPhone PRO for WhatsApp, Telegram, Settings, or Home.
 */
class LinkBridgeService : Service(), LinkPhoneClient.Listener {

    private val handler = Handler(Looper.getMainLooper())
    private var wakeLock: PowerManager.WakeLock? = null

    private val telemetryTask = object : Runnable {
        override fun run() {
            sendTelemetry()
            handler.postDelayed(this, 25_000L)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        ensureForegroundNotification("LinkPhone PRO fon rejimida faol")
        val pm = getSystemService(POWER_SERVICE) as PowerManager
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "LinkPhone::BridgeLock").apply {
            acquire(6 * 60 * 60 * 1000L)
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        LinkPhoneClient.listener = this
        LinkPhoneClient.connectWebSocket()
        handler.removeCallbacks(telemetryTask)
        handler.post(telemetryTask)
        return START_STICKY
    }

    override fun onDestroy() {
        handler.removeCallbacks(telemetryTask)
        runCatching {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        }
        super.onDestroy()
    }

    private fun readBattery(): Pair<Int?, Boolean> {
        val bm = registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = bm?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = bm?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
        val status = bm?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
        val pct = if (level >= 0 && scale > 0) (level * 100) / scale else null
        val charging =
            status == BatteryManager.BATTERY_STATUS_CHARGING ||
                status == BatteryManager.BATTERY_STATUS_FULL
        return Pair(pct, charging)
    }

    private fun sendTelemetry() {
        if (LinkPhoneClient.deviceId.isEmpty()) return
        val (pct, charging) = readBattery()
        LinkPhoneClient.sendJson(JSONObject().apply {
            put("type", "device:telemetry")
            put("deviceId", LinkPhoneClient.deviceId)
            if (pct != null) put("batteryLevel", pct)
            put("isCharging", charging)
            put("connectionType", "Android Native WS")
            put("connectionQuality", "Barqaror")
        })
    }

    private fun ensureForegroundNotification(statusLine: String) {
        val channelId = "linkphone_bridge"
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(channelId, "LinkPhone Fon Aloqasi", NotificationManager.IMPORTANCE_LOW)
        )
        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_IMMUTABLE
        )
        val notification = Notification.Builder(this, channelId)
            .setContentTitle("LinkPhone PRO ulangan")
            .setContentText(statusLine)
            .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
            .setContentIntent(openIntent)
            .setOngoing(true)
            .build()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(102, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(102, notification)
        }
    }

    override fun onConnected() {
        ensureForegroundNotification("Kompyuterga ulangan — boshqa ilovalarda ham faol")
        sendTelemetry()
    }

    override fun onDisconnected(reason: String) {
        ensureForegroundNotification("Qayta ulanmoqda...")
    }

    override fun onRemoteInput(payload: ControlInputPayload) {
        if (payload.action == "dial" && !payload.phoneNumber.isNullOrBlank()) {
            val cleaned = payload.phoneNumber.replace(Regex("[^\\d+*#]"), "").take(24)
            if (cleaned.isNotEmpty()) {
                handler.post {
                    val dialIntent = Intent(Intent.ACTION_DIAL, Uri.parse("tel:$cleaned")).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    startActivity(dialIntent)
                }
            }
            return
        }
        val svc = LinkAccessibilityService.instance ?: return
        when (payload.action) {
            "tap" -> svc.dispatchNormalizedTap(payload.x, payload.y)
            "swipe" -> svc.dispatchNormalizedSwipe(payload.x1, payload.y1, payload.x2, payload.y2)
            "text" -> if (!payload.text.isNullOrEmpty()) svc.dispatchText(payload.text)
            "key" -> if (!payload.key.isNullOrEmpty()) svc.dispatchKey(payload.key)
            "nav" -> if (!payload.key.isNullOrEmpty()) svc.dispatchNav(payload.key)
        }
    }

    override fun onStartMirrorRequested(resolution: String, fps: Int) {
        handler.post {
            val intent = Intent(this, MainActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                putExtra(MainActivity.EXTRA_PROMPT_PROJECTION, true)
            }
            startActivity(intent)
        }
    }

    override fun onStopMirrorRequested() {
        stopService(Intent(this, ScreenMirrorService::class.java))
    }
}
