package com.linkphone.pro.ui

import android.Manifest
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import com.linkphone.pro.network.ControlInputPayload
import com.linkphone.pro.network.LinkPhoneClient
import com.linkphone.pro.services.LinkAccessibilityService
import com.linkphone.pro.services.ScreenMirrorService
import kotlinx.coroutines.launch
import org.json.JSONObject

class MainActivity : AppCompatActivity(), LinkPhoneClient.Listener {

    private lateinit var serverInput: EditText
    private lateinit var codeInput: EditText
    private lateinit var statusText: TextView
    private lateinit var mirrorCheck: CheckBox
    private lateinit var remoteCheck: CheckBox
    private lateinit var notifyCheck: CheckBox

    private val qrLauncher = registerForActivityResult(ScanContract()) { result ->
        val contents = result.contents ?: return@registerForActivityResult
        // Parse ?pair=123456 URL from QR code
        val match = Regex("[?&]pair=(\\d{6})").find(contents)
        if (match != null) {
            codeInput.setText(match.groupValues[1])
            val server = contents.substringBefore("/?")
            if (server.startsWith("http")) serverInput.setText(server)
        }
    }

    private val mediaProjectionLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == RESULT_OK && result.data != null) {
            val svc = Intent(this, ScreenMirrorService::class.java).apply {
                putExtra(ScreenMirrorService.EXTRA_RESULT_CODE, result.resultCode)
                putExtra(ScreenMirrorService.EXTRA_DATA_INTENT, result.data)
            }
            ContextCompat.startForegroundService(this, svc)
            statusText.text = "Screen mirroring active via MediaProjection"
        } else {
            Toast.makeText(this, "Screen capture permission denied", Toast.LENGTH_SHORT).show()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        LinkPhoneClient.listener = this

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(48, 72, 48, 48)
        }

        val title = TextView(this).apply {
            text = "LinkPhone PRO Android"
            textSize = 22f
        }
        statusText = TextView(this).apply {
            text = "Not paired"
            setPadding(0, 12, 0, 24)
        }
        serverInput = EditText(this).apply {
            hint = "Server URL (e.g. https://your-host or http://192.168.1.10:3000)"
        }
        codeInput = EditText(this).apply {
            hint = "6-Digit Pairing Code"
        }
        mirrorCheck = CheckBox(this).apply { text = "Authorize Screen Mirroring"; isChecked = true }
        remoteCheck = CheckBox(this).apply { text = "Authorize Remote Control"; isChecked = true }
        notifyCheck = CheckBox(this).apply { text = "Authorize Notifications & Call Alerts"; isChecked = true }

        val scanQrBtn = Button(this).apply {
            text = "Scan QR Code"
            setOnClickListener { qrLauncher.launch(ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE)) }
        }
        val pairBtn = Button(this).apply {
            text = "Confirm & Pair Device"
            setOnClickListener { performPairing() }
        }
        val mirrorBtn = Button(this).apply {
            text = "Grant MediaProjection & Start Mirror"
            setOnClickListener { requestMediaProjection() }
        }
        val notifySettingsBtn = Button(this).apply {
            text = "Enable Notification Access"
            setOnClickListener { startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) }
        }
        val accessSettingsBtn = Button(this).apply {
            text = "Enable Remote Input Accessibility"
            setOnClickListener { startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) }
        }
        val disconnectBtn = Button(this).apply {
            text = "Disconnect"
            setOnClickListener {
                stopService(Intent(this@MainActivity, ScreenMirrorService::class.java))
                LinkPhoneClient.disconnect()
                statusText.text = "Disconnected"
            }
        }

        listOf(
            title, statusText, serverInput, codeInput,
            mirrorCheck, remoteCheck, notifyCheck,
            scanQrBtn, pairBtn, mirrorBtn, notifySettingsBtn, accessSettingsBtn, disconnectBtn
        ).forEach { root.addView(it) }

        setContentView(root)
        requestRuntimePermissions()
    }

    private fun requestRuntimePermissions() {
        val needed = mutableListOf(Manifest.permission.READ_PHONE_STATE, Manifest.permission.CAMERA)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            needed.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        val missing = needed.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isNotEmpty()) {
            requestPermissions(missing.toTypedArray(), 200)
        }
    }

    private fun readBattery(): Pair<Int?, Boolean> {
        val bm = registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = bm?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = bm?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
        val status = bm?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
        val pct = if (level >= 0 && scale > 0) (level * 100) / scale else null
        val charging = status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL
        return Pair(pct, charging)
    }

    private fun performPairing() {
        val baseUrl = serverInput.text.toString().trim()
        val code = codeInput.text.toString().trim()
        if (baseUrl.isEmpty() || code.length != 6) {
            Toast.makeText(this, "Enter server URL and 6-digit code", Toast.LENGTH_SHORT).show()
            return
        }
        val (pct, charging) = readBattery()
        lifecycleScope.launch {
            val res = LinkPhoneClient.confirmPairing(
                baseUrl, code, pct, charging,
                remoteCheck.isChecked, mirrorCheck.isChecked, notifyCheck.isChecked
            )
            res.onSuccess {
                LinkPhoneClient.connectWebSocket()
                statusText.text = "Paired (${it.first}) · Connecting WebSocket..."
            }.onFailure {
                statusText.text = "Pairing error: ${it.message}"
            }
        }
    }

    private fun requestMediaProjection() {
        val mgr = getSystemService(MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        mediaProjectionLauncher.launch(mgr.createScreenCaptureIntent())
    }

    override fun onConnected() {
        runOnUiThread {
            statusText.text = "Connected to LinkPhone PRO"
            val (pct, charging) = readBattery()
            LinkPhoneClient.sendJson(JSONObject().apply {
                put("type", "device:telemetry")
                put("deviceId", LinkPhoneClient.deviceId)
                if (pct != null) put("batteryLevel", pct)
                put("isCharging", charging)
                put("connectionType", "Android Native WS")
                put("connectionQuality", "Optimal")
            })
        }
    }

    override fun onDisconnected(reason: String) {
        runOnUiThread { statusText.text = "Disconnected: $reason" }
    }

    override fun onRemoteInput(payload: ControlInputPayload) {
        if (payload.action == "dial" && !payload.phoneNumber.isNullOrBlank()) {
            val cleaned = payload.phoneNumber.replace(Regex("[^\\d+*#]"), "").take(24)
            if (cleaned.isNotEmpty()) {
                runOnUiThread {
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
        runOnUiThread { requestMediaProjection() }
    }

    override fun onStopMirrorRequested() {
        stopService(Intent(this, ScreenMirrorService::class.java))
    }
}
