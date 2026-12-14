package org.aqimu.tilawa

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.WindowInsets
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import dev.tilawa.Passage
import dev.tilawa.SessionPolicy
import dev.tilawa.Tilawa
import dev.tilawa.TilawaEvent
import dev.tilawa.TilawaOptions
import kotlinx.coroutines.*
import org.json.JSONObject

class MainActivity : Activity() {
    private val ui = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private lateinit var web: WebView
    private lateinit var backups: Backups
    private var engine: Tilawa? = null
    private var stop: (suspend () -> Unit)? = null
    private var startJob: Job? = null
    private var finishing = false
    private var permissionAction: (() -> Unit)? = null

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        window.statusBarColor = Color.rgb(18, 44, 39)
        window.navigationBarColor = window.statusBarColor
        backups = Backups(this, ui, ::message, ::loadState)
        web = WebView(this)
        web.settings.javaScriptEnabled = true
        web.settings.allowFileAccessFromFileURLs = true
        web.settings.allowUniversalAccessFromFileURLs = false
        web.settings.allowContentAccess = false
        web.addJavascriptInterface(Bridge(), "Host")
        web.webChromeClient = WebChromeClient()
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = true
        }
        val frame = FrameLayout(this)
        frame.setBackgroundColor(Color.rgb(18, 44, 39))
        frame.addView(web, FrameLayout.LayoutParams(-1, -1))
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false)
            frame.setOnApplyWindowInsetsListener { view, insets ->
                val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
                insets
            }
        }
        setContentView(frame)
        web.loadUrl("file:///android_asset/index.html")
    }

    private fun evaluate(expression: String) {
        if (!isDestroyed) web.evaluateJavascript(expression, null)
    }
    private fun message(value: String) { evaluate("notice(${JSONObject.quote(value)})") }
    private fun loadState(value: String) { evaluate("applyBackup(${JSONObject.quote(value)})") }

    inner class Bridge {
        @JavascriptInterface fun initial(): String = backups.read()
        @JavascriptInterface fun save(value: String): Boolean = backups.save(value)
        @JavascriptInterface fun backup(action: String) { runOnUiThread { backups.run(action) } }

        @JavascriptInterface fun start(surah: Int, first: Int, last: Int, pronunciation: Boolean) {
            runOnUiThread {
                if (startJob?.isActive == true || stop != null || finishing) return@runOnUiThread
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    begin(surah, first, last, pronunciation)
                } else {
                    permissionAction = { begin(surah, first, last, pronunciation) }
                    requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 1)
                }
            }
        }
        @JavascriptInterface fun finishListening() { runOnUiThread { finishSession() } }
    }

    private fun begin(surah: Int, first: Int, last: Int, pronunciation: Boolean) {
        evaluate("listenState('loading')")
        message("تهيئة التسميع. قد يحتاج التشغيل الأول إلى تنزيل نموذج التعرّف ومرجع الآيات.")
        startJob = ui.launch {
            try {
                val active = engine ?: Tilawa.create(applicationContext, TilawaOptions(
                    telemetry = false,
                    recordEvidence = false
                )).also { engine = it }
                val policy = if (pronunciation) SessionPolicy(pronunciation = SessionPolicy.Pronunciation.All) else SessionPolicy()
                val session = active.startMemorization(Passage(surah, first, last), policy)
                val collect = launch(start = CoroutineStart.UNDISPATCHED) {
                    try {
                        session.events.collect { event ->
                            if (event is TilawaEvent.Position || event is TilawaEvent.Checker) {
                                evaluate("engineEvent(${JSONObject.quote(event.json)})")
                            }
                        }
                    } catch (failure: Exception) {
                        if (failure !is CancellationException) message("توقف المحرك أثناء التسميع. حاول مرة أخرى.")
                    }
                }
                try {
                    val mic = session.listen()
                    stop = {
                        try { mic.stop() } finally {
                            try { collect.join() } finally { session.dispose() }
                        }
                    }
                    evaluate("listenState('active')")
                    message("الميكروفون يعمل. ابدأ من الآية المحددة.")
                } catch (failure: Exception) {
                    collect.cancel()
                    session.dispose()
                    throw failure
                }
            } catch (cancel: CancellationException) {
                throw cancel
            } catch (failure: Exception) {
                android.util.Log.w("TilawaSession", "Could not open listener", failure)
                evaluate("listenState('idle')")
                message("تعذر بدء التسميع. تحقق من الاتصال لتنزيل النموذج ومن إذن الميكروفون.")
            }
        }
    }

    private fun finishSession() {
        if (finishing) return
        val close = stop
        stop = null
        if (close == null) {
            startJob?.cancel()
            evaluate("listenState('idle')")
            return
        }
        finishing = true
        evaluate("listenState('stopping')")
        ui.launch {
            try { close() } catch (_: Exception) {
                message("أُوقف التسميع. تعذر إنهاء نتيجة الجلسة.")
            } finally {
                finishing = false
                evaluate("listenState('idle')")
            }
        }
    }

    @Deprecated("Android activity back fallback for the local reader")
    override fun onBackPressed() {
        web.evaluateJavascript("closeOpenPanel()") { handled ->
            if (handled != "true") super.onBackPressed()
        }
    }

    override fun onStop() {
        finishSession()
        super.onStop()
    }

    override fun onDestroy() {
        val active = engine
        ui.launch {
            active?.dispose()
            ui.cancel()
        }
        web.destroy()
        super.onDestroy()
    }

    override fun onRequestPermissionsResult(code: Int, permissions: Array<out String>, results: IntArray) {
        super.onRequestPermissionsResult(code, permissions, results)
        if (code != 1) return
        val action = permissionAction
        permissionAction = null
        if (results.firstOrNull() == PackageManager.PERMISSION_GRANTED) action?.invoke()
        else message("امنح إذن الميكروفون من إعدادات الهاتف لتشغيل التسميع.")
    }

    @Deprecated("Android platform activity result callback")
    override fun onActivityResult(request: Int, result: Int, data: Intent?) {
        super.onActivityResult(request, result, data)
        backups.result(request, result, data)
    }
}
