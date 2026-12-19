package org.aqimu.tilawa

import android.app.*
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.SystemClock
import kotlinx.coroutines.*
import org.json.JSONObject
import java.util.concurrent.atomic.AtomicBoolean

internal data class Release(val tag: String, val url: String, val size: Long, val digest: String, val pages: String = "") {
    fun pack(): String = JSONObject().put("tag", tag).put("size", size).put("digest", digest).put("pages",pages)
        .put("asset",url.substringAfterLast('/')).toString()
}

// Only a user-initiated download starts a foreground service. The scheduled job
// retains its unmetered network constraint and uses the same transfer directly.
class UpdateService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var task: Job? = null

    override fun onBind(intent: Intent?) = null
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (task?.isActive == true) return START_NOT_STICKY
        val release = runCatching { ReaderJobs.unpack(intent?.getStringExtra("release").orEmpty()) }.getOrNull()
        if (release == null) {
            stopSelf()
            return START_NOT_STICKY
        }
        task = scope.launch {
            try {
                UpdateTransfer.run(this@UpdateService, release)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // Transfer has already reported the error in Settings and notifications.
            } finally {
                stopSelf()
            }
        }
        return START_NOT_STICKY
    }

    override fun onTimeout(startId: Int, fgsType: Int) {
        scope.cancel()
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }
}

internal object UpdateTransfer {
    private const val CHANNEL = "update_progress"
    private const val RESULT = 77
    private const val PROGRESS = 79
    const val INSTALL_PERMISSION = 812
    // Set and called exclusively on the main thread while the activity is resumed.
    private var resumed: java.lang.ref.WeakReference<MainActivity>? = null
    var foreground: MainActivity?
        get() = resumed?.get()
        set(value) { resumed = value?.let { java.lang.ref.WeakReference(it) } }
    fun dismissResult(c: Context) = c.getSystemService(NotificationManager::class.java).cancel(RESULT)
    private val claimed = AtomicBoolean(false)
    val busy get() = claimed.get()
    @Volatile private var percent = -1
    @Volatile private var amount = ""
    @Volatile private var failure = ""
    @Volatile private var retrying = ""

    private val main by lazy { android.os.Handler(android.os.Looper.getMainLooper()) }
    private fun changed() { main.post { foreground?.notifyDownload() } }
    fun state(c: Context, checking: Boolean): String {
        val nm = c.getSystemService(NotificationManager::class.java)
        return JSONObject().put("checking", checking).put("percent", percent).put("amount", amount).put("failed", failure.isNotEmpty())
            .put("reason",failure).put("retrying",retrying)
            .put("ready", if (busy) "" else ReaderJobs.ready(c)?.tag ?: "")
            .put("visible", nm.areNotificationsEnabled() &&
                nm.getNotificationChannel(CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE &&
                nm.getNotificationChannel("updates")?.importance != NotificationManager.IMPORTANCE_NONE)
            .toString()
    }

    private fun notification(c: Context, channel: String, title: String, text: String): Notification.Builder {
        val intent = Intent(c, MainActivity::class.java).putExtra("updates", true)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val tap = PendingIntent.getActivity(c, RESULT, intent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        return Notification.Builder(c, channel).setContentTitle(title).setContentText(text)
            .setContentIntent(tap).setSmallIcon(android.R.drawable.stat_sys_download_done)
    }

    private fun result(c: Context, title: String, text: String) {
        val nm = c.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel("updates", "التحديثات", NotificationManager.IMPORTANCE_DEFAULT))
        if (nm.areNotificationsEnabled()) nm.notify(RESULT,
            notification(c, "updates", title, text).setAutoCancel(true).build())
    }

    fun available(c: Context, tag: String) = result(c, "تحديث جديد $tag", "اضغط لفتح التحديثات.")

    suspend fun run(c: Context, r: Release) {
        if (!claimed.compareAndSet(false, true)) return
        val nm = c.getSystemService(NotificationManager::class.java)
        val service = c as? UpdateService
        failure = ""
        retrying = ""
        amount = ""
        percent = 0
        changed()
        try {
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "تنزيل التحديثات", NotificationManager.IMPORTANCE_LOW))
            nm.cancel(RESULT)
            val builder = notification(c, CHANNEL, "تنزيل التحديث ${r.tag} · ٠٪", "جارٍ الاتصال…")
                .setSmallIcon(android.R.drawable.stat_sys_download).setOngoing(true)
                .setOnlyAlertOnce(true).setCategory(Notification.CATEGORY_PROGRESS)
                .setColor(android.graphics.Color.rgb(0, 122, 218))
                .setProgress(100, 0, false)
            if (Build.VERSION.SDK_INT >= 31) builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
            if (service != null) service.startForeground(PROGRESS, builder.build())
            else if (nm.areNotificationsEnabled()) nm.notify(PROGRESS, builder.build())
            var last = 0L
            withContext(Dispatchers.IO) {
                ReaderJobs.download(c, r, { attempt, reason ->
                    retrying = "$reason إعادة المحاولة $attempt من 3…"
                    changed()
                }) { bytes, total ->
                    if (bytes > 0) retrying = ""
                    val value = (bytes * 100 / total).toInt()
                    val now = SystemClock.elapsedRealtime()
                    if (bytes > 0 && value < 100 && now - last < 1000) return@download
                    last = now
                    val locale = java.util.Locale.forLanguageTag("ar")
                    amount = if (bytes < 1000000) String.format(locale, "%d ك.ب. من %.1f م.ب.", bytes / 1000, total / 1e6)
                        else String.format(locale, "%.1f من %.1f م.ب.", bytes / 1e6, total / 1e6)
                    percent = value
                    changed()
                    val title = if (value == 100) "اكتمل التنزيل، جارٍ التحقق…"
                        else String.format(locale, "تنزيل التحديث %s · %d٪", r.tag, value)
                    runCatching {
                        if (nm.areNotificationsEnabled()) nm.notify(PROGRESS,
                            builder.setContentTitle(title).setContentText(amount).setProgress(100, value, false).build())
                    }
                }
            }
            currentCoroutineContext().ensureActive()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            failure = updateReason(e)
            runCatching { result(c, "تعذر إكمال التحديث", failure) }
            throw e
        } finally {
            try {
                if (service != null) service.stopForeground(Service.STOP_FOREGROUND_REMOVE)
                else nm.cancel(PROGRESS)
            } finally {
                retrying = ""
                percent = -1
                claimed.set(false)
                changed()
            }
        }
        withContext(Dispatchers.Main.immediate) {
            runCatching { result(c, "التحديث ${r.tag} جاهز", "اضغط لبدء التثبيت.") }
            foreground?.offerUpdate()
        }
    }
}
