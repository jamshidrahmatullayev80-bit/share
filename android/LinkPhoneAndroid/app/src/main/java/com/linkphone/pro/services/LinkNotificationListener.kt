package com.linkphone.pro.services

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import com.linkphone.pro.network.LinkPhoneClient
import org.json.JSONObject

class LinkNotificationListener : NotificationListenerService() {

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null || LinkPhoneClient.deviceToken.isEmpty()) return
        if (sbn.packageName == packageName) return

        val extras = sbn.notification.extras
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: return
        val body = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString().orEmpty()
        val pkg = sbn.packageName
        val kind = when {
            pkg.contains("messaging") || pkg.contains("mms") || pkg.contains("sms") -> "sms"
            pkg.contains("dialer") || pkg.contains("telecom") -> "call"
            else -> "app"
        }

        LinkPhoneClient.sendJson(JSONObject().apply {
            put("type", "notification:push")
            put("deviceId", LinkPhoneClient.deviceId)
            put("kind", kind)
            put("appName", pkg.substringAfterLast('.'))
            put("title", title.take(140))
            put("body", body.take(500))
        })
    }
}
