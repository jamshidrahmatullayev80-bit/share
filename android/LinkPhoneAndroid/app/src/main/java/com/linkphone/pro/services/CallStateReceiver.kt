package com.linkphone.pro.services

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.telephony.TelephonyManager
import com.linkphone.pro.network.LinkPhoneClient
import org.json.JSONObject

/**
 * Broadcasts incoming phone call notification metadata to the paired PC when READ_PHONE_STATE is granted.
 * Does not route call audio or answer calls automatically.
 */
class CallStateReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != TelephonyManager.ACTION_PHONE_STATE_CHANGED) return
        if (LinkPhoneClient.deviceToken.isEmpty()) return

        val state = intent.getStringExtra(TelephonyManager.EXTRA_STATE) ?: return
        val incomingNumber = intent.getStringExtra(TelephonyManager.EXTRA_INCOMING_NUMBER)

        val mappedState = when (state) {
            TelephonyManager.EXTRA_STATE_RINGING -> "ringing"
            TelephonyManager.EXTRA_STATE_OFFHOOK -> "active"
            TelephonyManager.EXTRA_STATE_IDLE -> "ended"
            else -> return
        }

        LinkPhoneClient.sendJson(JSONObject().apply {
            put("type", "notification:push")
            put("deviceId", LinkPhoneClient.deviceId)
            put("kind", "call")
            put("appName", "Phone")
            put("title", if (mappedState == "ringing") "Incoming Call" else "Call Status Update")
            put("body", if (mappedState == "ringing") "Phone is ringing" else "Call $mappedState")
            if (!incomingNumber.isNullOrBlank()) put("callerNumber", incomingNumber)
            put("callState", mappedState)
        })
    }
}
