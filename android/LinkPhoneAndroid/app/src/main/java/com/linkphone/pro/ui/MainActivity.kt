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
import com.linkphone.pro.services.LinkBridgeService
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
        val match = Regex("[?&]pair=(\\d{6})").find(contents)
        if (match != null) {
            codeInput.setText(match.groupValues[1])
            val server = contents.substringBefore("?").trimEnd('/')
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
            statusText.text = "Ekran uzatish faol — boshqa ilovalarga chiqsangiz ham ishlayveradi"
        } else {
            LinkPhoneClient.sendJson(JSONObject().apply {
                put("type", "screen:rejected")
                put("deviceId", LinkPhoneClient.deviceId)
                put("reason", "Telefonda ekran yozish ruxsati berilmadi.")
            })
            Toast.makeText(this, "Ekran uzatish ruxsati rad etildi", Toast.LENGTH_SHORT).show()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(48, 72, 48, 48)
        }

        val title = TextView(this).apply {
            text = "LinkPhone PRO Android"
            textSize = 22f
        }
        statusText = TextView(this).apply {
            text = "Ulanmagan"
            setPadding(0, 12, 0, 24)
        }
        serverInput = EditText(this).apply {
            hint = "Server URL (masalan https://share-npkl.onrender.com)"
        }
        codeInput = EditText(this).apply {
            hint = "6 xonali ulanish kodi"
        }
        mirrorCheck = CheckBox(this).apply { text = "Ekran uzatishga ruxsat berish"; isChecked = true }
        remoteCheck = CheckBox(this).apply { text = "Masofaviy boshqaruvga ruxsat berish"; isChecked = true }
        notifyCheck = CheckBox(this).apply { text = "Qo‘ng‘iroq va bildirishnomalarni yuborish"; isChecked = true }

        val scanQrBtn = Button(this).apply {
            text = "QR kodni skanerlash"
            setOnClickListener { qrLauncher.launch(ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE)) }
        }
        val pairBtn = Button(this).apply {
            text = "Tasdiqlash va ulash"
            setOnClickListener { performPairing() }
        }
        val mirrorBtn = Button(this).apply {
            text = "Ekran uzatishni yoqish (fon rejimida ishlaydi)"
            setOnClickListener { requestMediaProjection() }
        }
        val notifySettingsBtn = Button(this).apply {
            text = "Bildirishnoma ruxsatini yoqish"
            setOnClickListener { startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) }
        }
        val accessSettingsBtn = Button(this).apply {
            text = "Masofaviy bosish/yozish ruxsatini yoqish"
            setOnClickListener { startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) }
        }
        val disconnectBtn = Button(this).apply {
            text = "Aloqani uzish"
            setOnClickListener {
                clearSavedSession()
                stopService(Intent(this@MainActivity, ScreenMirrorService::class.java))
                stopService(Intent(this@MainActivity, LinkBridgeService::class.java))
                LinkPhoneClient.disconnect()
                statusText.text = "Aloqa uzildi"
            }
        }

        listOf(
            title, statusText, serverInput, codeInput,
            mirrorCheck, remoteCheck, notifyCheck,
            scanQrBtn, pairBtn, mirrorBtn, notifySettingsBtn, accessSettingsBtn, disconnectBtn
        ).forEach { root.addView(it) }

        setContentView(root)
        requestRuntimePermissions()
        restoreSavedSession()

        if (intent?.getBooleanExtra(EXTRA_PROMPT_PROJECTION, false) == true) {
            requestMediaProjection()
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (intent.getBooleanExtra(EXTRA_PROMPT_PROJECTION, false)) {
            requestMediaProjection()
        }
    }

    private fun restoreSavedSession() {
        val prefs = getSharedPreferences("linkphone_prefs", MODE_PRIVATE)
        val savedUrl = prefs.getString("server_url", null).orEmpty()
        val savedToken = prefs.getString("device_token", null).orEmpty()
        val savedId = prefs.getString("device_id", null).orEmpty()
        if (savedUrl.isNotEmpty()) serverInput.setText(savedUrl)
        if (savedUrl.isNotEmpty() && savedToken.isNotEmpty() && savedId.isNotEmpty()) {
            LinkPhoneClient.serverBaseUrl = savedUrl
            LinkPhoneClient.deviceToken = savedToken
            LinkPhoneClient.deviceId = savedId
            ContextCompat.startForegroundService(this, Intent(this, LinkBridgeService::class.java))
            statusText.text = "Saqlangan aloqa faol ($savedId)"
        }
    }

    private fun saveSession(serverUrl: String, deviceId: String, token: String) {
        getSharedPreferences("linkphone_prefs", MODE_PRIVATE).edit()
            .putString("server_url", serverUrl)
            .putString("device_id", deviceId)
            .putString("device_token", token)
            .apply()
    }

    private fun clearSavedSession() {
        getSharedPreferences("linkphone_prefs", MODE_PRIVATE).edit().clear().apply()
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
        val baseUrl = serverInput.text.toString().trim().trimEnd('/')
        val code = codeInput.text.toString().trim()
        if (baseUrl.isEmpty() || code.length != 6) {
            Toast.makeText(this, "Server URL va 6 xonali kodni kiriting", Toast.LENGTH_SHORT).show()
            return
        }
        val (pct, charging) = readBattery()
        lifecycleScope.launch {
            val res = LinkPhoneClient.confirmPairing(
                baseUrl, code, pct, charging,
                remoteCheck.isChecked, mirrorCheck.isChecked, notifyCheck.isChecked
            )
            res.onSuccess { (id, token) ->
                saveSession(baseUrl, id, token)
                ContextCompat.startForegroundService(
                    this@MainActivity,
                    Intent(this@MainActivity, LinkBridgeService::class.java)
                )
                statusText.text = "Ulandi ($id) · Fon xizmati faollashtirildi"
            }.onFailure {
                statusText.text = "Ulanish xatosi: ${it.message}"
            }
        }
    }

    private fun requestMediaProjection() {
        val mgr = getSystemService(MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        mediaProjectionLauncher.launch(mgr.createScreenCaptureIntent())
    }

    override fun onConnected() {
        runOnUiThread {
            statusText.text = "LinkPhone PRO serveriga ulangan"
        }
    }

    override fun onDisconnected(reason: String) {
        runOnUiThread { statusText.text = "Ulanish uzildi: $reason" }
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

    companion object {
        const val EXTRA_PROMPT_PROJECTION = "prompt_projection"
    }
}
