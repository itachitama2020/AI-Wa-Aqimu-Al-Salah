package org.aqimu.tilawa

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.view.WindowInsets
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import dev.tilawa.Passage
import dev.tilawa.SessionPolicy
import dev.tilawa.Tilawa
import dev.tilawa.TilawaEvent
import dev.tilawa.TilawaOptions
import dev.tilawa.TilawaSession
import kotlinx.coroutines.*
import org.json.JSONObject

class MainActivity : Activity() {
    private val ui = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private lateinit var web: WebView
    private lateinit var backups: Backups
    private val recordings by lazy { Recordings(this, ui, ::message) }
    private val cues by lazy { SessionCue(applicationContext) }
    private var engine: Tilawa? = null
    private var preparing: Deferred<Tilawa>? = null
    private var stop: (suspend (Boolean) -> Unit)? = null
    // Only the recognizer survives a pause, never AudioRecord or the file writer.
    private data class Held(val owner: Int, val session: TilawaSession, val offset: Long)
    private var held: Held? = null
    private fun dropHeld() {
        val old = held ?: return
        held = null
        old.session.dispose()
    }
    private var abandonRecognition: (() -> Unit)? = null
    private var examExited = false
    private var startJob: Job? = null
    private var finishJob: Job? = null
    private var listenerId = 0
    private fun listenerStatus() = when {
        finishJob?.isCompleted == false -> "stopping"
        stop != null -> "active"
        startJob?.isCompleted == false || permissionAction != null -> "loading"
        else -> "idle"
    }
    private fun signalListener(value: String, owner: Int = listenerId, background: Boolean = false) {
        if (closing) return
        val script = "window.nativeListening?.($owner,'$value',$background)"
        if (value == "loading") return evaluate(script)
        // The ring is composited separately from the page. Request a frame
        // after the DOM change is ready, even on a completely stationary page.
        web.evaluateJavascript(script) {
            if (!closing && owner == listenerId && web.isAttachedToWindow) {
                web.postVisualStateCallback(owner.toLong(), object : WebView.VisualStateCallback() {
                    override fun onComplete(requestId: Long) {
                        if (!closing && requestId == listenerId.toLong()) web.postInvalidateOnAnimation()
                    }
                })
            }
        }
    }
    private var started = false
    private var keepReaderAwake = false
    private var closing = false
    private var pageTransfer: Job? = null
    private var editionTransfer: Job? = null
    private val selections = kotlinx.coroutines.channels.Channel<Pair<String,Boolean>>(32)
    private var pageLoaded = false
    private fun screenInteractive() = getSystemService(PowerManager::class.java)?.isInteractive != false
    private val verseTools by lazy { VerseTools(this, ui, ::evaluate) }
    @Volatile private var updateAction: Job? = null
    private val updates = PanelOwner()
    private val sharing = PanelOwner()
    private val backupPanel = PanelOwner()
    private var updateChoice: Job? = null
    private var shareAction: Job? = null
    private var requestingNotifications = false
    internal fun notifyDownload() {
        if (updates.visible && pageLoaded && !closing && UpdateTransfer.foreground === this)
            evaluate("window.downloadChanged?.()")
    }

    internal fun requestDownloadNotifications() {
        if (Build.VERSION.SDK_INT < 33 || !canOfferUpdate() ||
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return
        requestingNotifications = true
        try {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 78)
        } catch (_: RuntimeException) {
            requestingNotifications = false
            notifyDownload()
        }
    }

    override fun onResume() {
        super.onResume()
        UpdateTransfer.foreground = this
        if (pageLoaded) evaluate("window.syncListening?.()")
        notifyDownload()
        offerUpdate()
    }

    override fun onPause() {
        if (UpdateTransfer.foreground === this) UpdateTransfer.foreground = null
        // Android can pause before the WebView gets visibilitychange. Checkpoint
        // a pending swipe/recitation without waiting for a suspended JS timer.
        if (pageLoaded) evaluate("window.flushReaderSave?.()")
        // Screen-off can leave the activity paused before onStop arrives.
        if (!screenInteractive()) {
            finishSession(background = true)
            recordings.stopPlayback()
        }
        super.onPause()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) offerUpdate()
    }

    internal fun canOfferUpdate() = started && !closing && !isFinishing && !isDestroyed &&
        UpdateTransfer.foreground === this && hasWindowFocus() && pageLoaded && !backups.inProgress &&
        !requestingNotifications && stop == null && permissionAction == null && startJob?.isCompleted != false &&
        finishJob?.isCompleted != false

    internal fun offerUpdate() {
        if (!canOfferUpdate() || updateAction?.isActive == true || UpdateTransfer.busy) return
        if (ReaderJobs.pendingInstall(this))
            updates.capture().let { visit ->
                updateAction = ReaderJobs.action(this, "install", "", ui, panelReporter(visit), visit).also {
                    it.invokeOnCompletion { runOnUiThread { notifyDownload() } }
                }
            }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        openNotificationTarget()
    }

    private fun openNotificationTarget() {
        if (pageLoaded && intent.action == "org.aqimu.tilawa.PLAYBACK_OPTIONS") {
            intent.action = null
            verseTools.openOptions()
            return
        }
        if (pageLoaded && intent.getBooleanExtra("updates", false)) {
            intent.removeExtra("updates")
            evaluate("showUpdates()")
        }
    }
    private var permissionAction: (() -> Unit)? = null

    @Suppress("DEPRECATION") // Explicitly disable file URL access on older WebView versions.
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        window.statusBarColor = Color.rgb(18, 44, 39)
        window.navigationBarColor = window.statusBarColor
        backups = Backups(this, ui, ::panelMessage, ::loadState, backupPanel::capture, state) {
            evaluate("window.backupChanged?.()")
            if (!closing) web.post { offerUpdate() }
        }
        ui.launch(Dispatchers.IO) { ReaderJobs.cleanupInstalled(applicationContext) }
        ui.launch(Dispatchers.IO) {
            ContentJobs.schedule(applicationContext)
            for ((source,on) in selections) ContentJobs.select(applicationContext, source, on)
        }
        ui.launch(Dispatchers.IO) {
            runCatching { ReaderJobs.schedule(applicationContext) }.onFailure {
                withContext(Dispatchers.Main) {
                    if (!closing) message("تعذّرت جدولة الخدمات. راجع إعدادات التحديث والنسخ.")
                }
            }
        }
        web = WebView(this)
        web.settings.javaScriptEnabled = true
        web.settings.allowFileAccess = false
        web.settings.allowFileAccessFromFileURLs = false
        web.settings.allowUniversalAccessFromFileURLs = false
        web.settings.allowContentAccess = false
        web.addJavascriptInterface(Bridge(), "Host")
        web.webChromeClient = WebChromeClient()
        web.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView, url: String) {
                pageLoaded = true
                openNotificationTarget()
                offerUpdate()
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = true

            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
                val url = request.url
                if (request.method != "GET" || url.scheme != "https" || url.encodedAuthority != ASSET_HOST ||
                    url.encodedQuery != null || (request.isForMainFrame && url.encodedPath != "/index.html")) {
                    return unavailableAsset()
                }
                val path = url.encodedPath?.removePrefix("/") ?: return unavailableAsset()
                val type = when (path) {
                    "index.html" -> "text/html"
                    "reader.css", "words.css", "review.css", "goals.css", "verse-tools.css", "exam.css", "glass.css",
                    "search-ink.css", "verse-search.css", "swipe.css" -> "text/css"
                    "quran.js", "print-data.js", "classic.js", "downloads.js", "reader.js", "session-controls.js", "activity.js", "replay-lines.js", "words.js", "hizb.js", "review.js", "headings.js", "verse-tools.js", "playlists.js", "exam-engine.js", "exam-pages.js", "exam.js",
                    "search-ink.js", "verse-search.js" -> "application/javascript"
                    "plex.woff2", "digits.woff2" -> "font/woff2"
                    else -> when {
                        PREVIEW.matches(path) -> "image/png"
                        SCAN_ASSET.matches(path) -> "image/jpeg"
                        PAGE_ASSET.matches(path) || CLASSIC_ASSET.matches(path) || PRINT_ASSET.matches(path) -> "image/svg+xml"
                        else -> return unavailableAsset()
                    }
                }
                return try {
                    val stream = if (path.startsWith("prints/")) {
                        val source = path.split('/')[1]
                        val n = path.takeLast(7).take(3).toInt()
                        if (n !in 1..604) return unavailableAsset()
                        if (SCAN_ASSET.matches(path)) {
                            ScanRenderer.image(ScanFiles.books.getValue(source),noBackupFilesDir,n)
                                ?: return unavailableAsset()
                        } else {
                            if (source !in EditionStore.ids) return unavailableAsset()
                            ContentJobs.editions(applicationContext).read(source,n)?.inputStream()
                                ?: return unavailableAsset()
                        }
                    } else if (CLASSIC_ASSET.matches(path)) {
                        val book=ScanFiles.wordBooks.getValue(path.split('/')[1])
                        val number=path.takeLast(7).take(3).toInt()
                        book.wordPage(noBackupFilesDir,number)?.inputStream() ?: return unavailableAsset()
                    } else if (path.startsWith("pages/")) {
                        val store = ContentJobs.store(applicationContext,path.startsWith("pages/mono/"))
                        val page = store.byPath[path.replace("pages/mono/","pages/tajweed/")] ?: return unavailableAsset()
                        val bytes = store.read(page) ?: return unavailableAsset()
                        if (!path.startsWith("pages/hafs/"))
                            PageData.unpack(bytes.inputStream()).inputStream()
                        else bytes.inputStream()
                    } else assets.open(path)
                    WebResourceResponse(type, if (path.endsWith(".woff2") || type=="image/jpeg" || type=="image/png") null else "UTF-8", stream)
                } catch (_: java.io.IOException) {
                    unavailableAsset()
                }
            }
        }
        val frame = FrameLayout(this)
        frame.setBackgroundColor(Color.rgb(18, 44, 39))
        frame.addView(web, FrameLayout.LayoutParams(-1, -1))
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false)
            frame.setOnApplyWindowInsetsListener { view, insets ->
                val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
                insets
            }
        }
        setContentView(frame)
        web.settings.textZoom = (resources.configuration.fontScale * 100).toInt().coerceAtLeast(100)
        web.loadUrl("https://$ASSET_HOST/index.html")
    }

    private fun unavailableAsset() = WebResourceResponse(
        "text/plain", "UTF-8", 404, "Not Found", mapOf("Cache-Control" to "no-store"), byteArrayOf().inputStream()
    )

    private fun evaluate(expression: String) {
        if (!closing) web.evaluateJavascript(expression, null)
    }
    private fun readerError(value: String) { evaluate("readerError(${JSONObject.quote(value)})") }
    private fun panelMessage(revision: Int, value: String) {
        evaluate("window.panelNotice?.($revision,${JSONObject.quote(value)})")
    }
    private fun panelReporter(visit: PanelOwner.Visit?): (String) -> Unit = { value ->
        if (visit == null) message(value)
        else if (visit()) panelMessage(visit.revision, value)
    }
    private fun message(value: String) { evaluate("notice(${JSONObject.quote(value)})") }
    private fun loadState(value: String, done: () -> Unit) {
        if (closing) done()
        else web.evaluateJavascript("typeof applyBackup === 'function' && (applyBackup(${JSONObject.quote(value)}), true)") { applied ->
            if (applied != "true" && !closing) web.reload()
            done()
        }
    }

    inner class Bridge {
        @JavascriptInterface fun offlineStatus(): String = ContentJobs.status(applicationContext)
        @JavascriptInterface fun offlineDownload(source: String, on: Boolean) {
            if (source.length <= 20) selections.trySend(source to on)
        }
        @JavascriptInterface fun printPosition(source: String): Int {
            if (source !in EditionStore.ids && source !in ScanFiles.books) return 1
            return getSharedPreferences("print-positions",MODE_PRIVATE)
                .getInt(source,0).coerceIn(0,604)
        }
        @JavascriptInterface fun printPage(source: String, page: Int, token: Int) {
            if ((source !in EditionStore.ids && source !in ScanFiles.books) || page !in 1..604) return
            runOnUiThread {
                if (closing) return@runOnUiThread
                editionTransfer?.cancel()
                editionTransfer = ui.launch {
                    val chapter = try {
                        withContext(Dispatchers.IO) {
                            val book = ScanFiles.books[source]
                            if (book != null) return@withContext if (book.ready(noBackupFilesDir)!=null) -1 else 0
                            val cache = ContentJobs.editions(applicationContext)
                            if (cache.read(source,page) == null) {
                                if (!ContentJobs.isSelected(applicationContext,source)) return@withContext 0
                                cache.ensure(source,page)
                            }
                            cache.surah(source,page)
                        }
                    } catch (e: CancellationException) { throw e }
                      catch (_: Exception) { 0 }
                    evaluate("window.printArrived?.($token,$chapter)")
                }
            }
        }
        @JavascriptInterface fun rememberPrint(source: String, page: Int) {
            if ((source in EditionStore.ids || source in ScanFiles.books) && page in 1..604)
                getSharedPreferences("print-positions",MODE_PRIVATE).edit().putInt(source,page).apply()
        }
        @JavascriptInterface fun fetchPage(path: String, token: Int) {
            if (!PAGE_ASSET.matches(path)) return
            runOnUiThread {
                if (closing) return@runOnUiThread
                pageTransfer?.cancel()
                pageTransfer = ui.launch {
                    val ok = try {
                        withContext(Dispatchers.IO) {
                            val store = ContentJobs.store(applicationContext,path.startsWith("pages/mono/"))
                            val page = store.byPath.getValue(path.replace("pages/mono/","pages/tajweed/"))
                            store.fetch(listOf(page), repair = true)
                            ContentJobs.pageFetched(applicationContext,path)
                            store.present(page)
                        }
                    } catch (e: CancellationException) { throw e }
                      catch (_: Exception) { false }
                    evaluate("window.pageArrived?.($token,$ok)")
                }
            }
        }
        @JavascriptInterface fun playlistPosition(uid: String): String =
            RecitationService.playlistPosition(this@MainActivity, uid)
        @JavascriptInterface fun forgetPlaylist(uid: String) {
            runOnUiThread { RecitationService.forgetPlaylist(this@MainActivity, uid) }
        }
        @JavascriptInterface fun verseAction(action: String, data: String) {
            val playback = action == "play" || action == "resume"
            if (data.length > (if (action == "play") 262144 else 24000)) return
            runOnUiThread {
                // The WebView asks for its book list while loading, possibly before onStart.
                if (closing) return@runOnUiThread
                if (!started && action != "list" && action != "sync" && action != "stop") {
                    if (playback) verseTools.handle("inactive", data)
                    return@runOnUiThread
                }
                if (playback) {
                    if (!screenInteractive()) {
                        verseTools.handle("inactive", data)
                        return@runOnUiThread
                    }
                    if (stop != null || permissionAction != null || startJob?.isCompleted == false ||
                        finishJob?.isCompleted == false) {
                        verseTools.handle("busy", data)
                        return@runOnUiThread
                    }
                    recordings.stopPlayback()
                }
                verseTools.handle(action, data)
            }
        }
        @JavascriptInterface fun keepAwake(enabled: Boolean) {
            runOnUiThread {
                if (closing) return@runOnUiThread
                keepReaderAwake = enabled
                web.keepScreenOn = started && enabled
            }
        }
        @JavascriptInterface fun options(): String = try {
            ReaderJobs.options(this@MainActivity)
        } catch (failure: Exception) {
            android.util.Log.w("ReaderBridge", "Options unavailable: ${failure.javaClass.simpleName}")
            """{"readFailed":true}"""
        }
        @JavascriptInterface fun watchBackups(enabled: Boolean, revision: Int) {
            backupPanel.watch(enabled, revision)
            if (!enabled) runOnUiThread { backups.dismissStaleDialog() }
        }
        @JavascriptInterface fun watchUpdates(enabled: Boolean, revision: Int) = updates.watch(enabled, revision)
        @JavascriptInterface fun officialLink(): String = ReaderJobs.officialLink()
        @JavascriptInterface fun watchSharing(enabled: Boolean, revision: Int) {
            sharing.watch(enabled, revision)
            if (!enabled) runOnUiThread { shareAction?.cancel() }
        }
        @JavascriptInterface fun downloadState(): String = try {
            UpdateTransfer.state(this@MainActivity, updateAction?.isActive == true)
        } catch (failure: Exception) {
            android.util.Log.w("ReaderBridge", "Update status unavailable: ${failure.javaClass.simpleName}")
            JSONObject().put("checking", updateAction?.isActive == true || UpdateTransfer.busy)
                .put("failed", true).put("reason", "تعذّر قراءة حالة التحديث.").toString()
        }
        @JavascriptInterface fun service(action: String, value: String) {
            if (action == "backup" && value in listOf("manual", "auto")) {
                backup(value)
                return
            }
            val current = when (action) {
                "apk", "link", "officialDownload" -> sharing.capture()
                "check", "install", "update", "notifications" -> updates.capture()
                else -> null
            }
            runOnUiThread {
                if (started && !closing) {
                    fun launchAction() = ReaderJobs.action(this@MainActivity, action, value, ui, panelReporter(current), current)
                    if (action == "check" || action == "install") {
                        if (updateAction?.isActive != true) {
                            // Explicit downloads outlive their originating panel.
                            updateAction = launchAction().also {
                                it.invokeOnCompletion { runOnUiThread { notifyDownload() } }
                            }
                        }
                    } else if (action == "update") {
                        updateChoice?.cancel()
                        updateChoice = launchAction()
                    } else if (action == "apk") {
                        if (shareAction?.isActive != true && current?.invoke() == true)
                            shareAction = launchAction()
                    } else launchAction()
                }
            }
        }
        @JavascriptInterface fun recordings(): String = recordings.list()
        @JavascriptInterface fun audioTime(): Int = recordings.elapsed
        @JavascriptInterface fun recordingId(): String = recordings.currentId
        @JavascriptInterface fun recordingRange(id: String, first: String, last: String) = recordings.saveRange(id, first, last)
        @JavascriptInterface fun segment(key: String, from: Int, to: Int) {
            runOnUiThread {
                if (started && !closing && stop == null && permissionAction == null &&
                    startJob?.isCompleted != false && finishJob?.isCompleted != false)
                    recordings.segment(key,from,to)
            }
        }
        @JavascriptInterface fun audio(action: String, id: String, at: Int) {
            runOnUiThread {
                if (!started || closing) return@runOnUiThread
                if (stop != null || permissionAction != null || startJob?.isCompleted == false ||
                    finishJob?.isCompleted == false) message("أوقف التسميع أولًا.")
                else { verseTools.stop(); recordings.action(action, id, at) }
            }
        }
        @JavascriptInterface fun initial(): String = backups.read()
        @JavascriptInterface fun save(value: String): Boolean = backups.save(value)
        @JavascriptInterface fun backup(action: String) {
            val visit = backupPanel.capture()
            runOnUiThread {
                if (!started || closing || (!visit() && action != "manual")) return@runOnUiThread
                if (startJob?.isCompleted == false || stop != null || finishJob?.isCompleted == false ||
                    permissionAction != null) {
                    evaluate("window.backupChanged?.()")
                    panelMessage(visit.revision, "أوقف التسميع قبل استخدام النسخ الاحتياطي.")
                } else backups.run(action, visit)
            }
        }

        // Calls on this WebView bridge are serialized. Consume on entry, including
        // rejected starts, so an exam never inherits the reader's timeout.
        private var nextSound = false
        @JavascriptInterface fun sessionCue(mode: String) { nextSound = mode == "sound" }
        @JavascriptInterface fun endPausedCue(mode: String) {
            runOnUiThread {
                if (started && !closing && stop == null && startJob?.isCompleted != false &&
                    finishJob?.isCompleted != false && permissionAction == null)
                    { dropHeld(); ui.launch { cues.play(mode == "sound") } }
            }
        }
        private var nextSilenceSeconds = 0
        @JavascriptInterface fun silenceTimeout(seconds: Int) {
            nextSilenceSeconds = if (seconds in SilenceDetector.allowedSeconds) seconds else 0
        }

        @JavascriptInterface fun examCue(sound: Boolean, vibration: Boolean) {
            ui.launch {
                if (started && !closing) {
                    if (sound) cues.play(true)
                    if (vibration) cues.play(false)
                }
            }
        }
        @JavascriptInterface fun start(surah: Int, first: Int, last: Int, pronunciation: Boolean, free: Boolean, temporary: Boolean, exam: Boolean, owner: Int, resumeOwner: Int) {
            val sound = nextSound
            nextSound = false
            val silenceSeconds = nextSilenceSeconds
            nextSilenceSeconds = 0
            runOnUiThread {
                if (closing) return@runOnUiThread
                val status = listenerStatus()
                if (status != "idle") {
                    signalListener(if (owner == listenerId) status else "idle", owner)
                    return@runOnUiThread
                }
                listenerId = owner
                if (!started || !screenInteractive()) {
                    signalListener("idle")
                    return@runOnUiThread
                }
                if (backups.inProgress) {
                    signalListener("idle")
                    readerError("أكمل عملية النسخ أو الاستعادة قبل بدء التسميع.")
                    return@runOnUiThread
                }
                if (surah !in 1..114 || first !in 1..286 || last !in first..286) {
                    signalListener("idle")
                    return@runOnUiThread
                }
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    begin(surah, first, last, pronunciation, free, silenceSeconds, sound, temporary, exam, resumeOwner)
                } else if (requestingNotifications) {
                    signalListener("idle")
                    readerError("أكمل طلب إذن الإشعارات ثم أعد تشغيل التسميع.")
                } else {
                    permissionAction = { if (started && !closing) begin(surah, first, last, pronunciation, free, silenceSeconds, sound, temporary, exam, resumeOwner) }
                    try {
                        requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 1)
                    } catch (_: RuntimeException) {
                        permissionAction = null
                        signalListener("idle")
                        readerError("تعذّر طلب إذن الميكروفون. تحقّق من إعدادات التطبيق.")
                    }
                }
            }
        }
        // A WebView suspended during stop can miss the final message. Query the
        // real owner on Main, without ending or restarting a later session.
        @JavascriptInterface fun checkListening(ticket: Int, owner: Int) {
            runOnUiThread {
                if (closing) return@runOnUiThread
                val state = if (owner == listenerId) listenerStatus() else "idle"
                evaluate("window.reconcileListening?.($ticket,'$state',$owner)")
            }
        }
        @JavascriptInterface fun finishListening(owner: Int, pause: Boolean) = stopListening(owner, false, pause)
        @JavascriptInterface fun cancelExam(owner: Int) = stopListening(owner, true)

        private fun stopListening(owner: Int, discard: Boolean, pause: Boolean = false) {
            runOnUiThread {
                if (owner != listenerId || closing) return@runOnUiThread
                if (discard) {
                    // Keep this hook through a pending pause or overload drain.
                    examExited = true
                    abandonRecognition?.invoke()
                }
                if (permissionAction != null) {
                    permissionAction = null
                    signalListener("idle")
                } else if (stop == null && startJob?.isCompleted != false && finishJob?.isCompleted != false) {
                    signalListener("idle")
                } else finishSession(pause = pause)
            }
        }
    }

    // The initial model may require a download. A cancelled tap must not hold
    // the controls until it finishes or start a second competing download.
    private suspend fun readyEngine(): Tilawa {
        engine?.let { return it }
        val pending = preparing?.takeUnless { it.isCancelled } ?: ui.async {
            withTimeoutOrNull(180_000L) {
                withContext(Dispatchers.Default) {
                    Tilawa.create(applicationContext, TilawaOptions(telemetry = false, recordEvidence = false))
                }.also { engine = it }
            } ?: error("model startup timeout")
        }.also { preparing = it }
        // The SDK may perform blocking I/O during its own cancellation. Bound
        // the caller's wait independently of the download cleanup.
        return withTimeoutOrNull(180_000L) { pending.await() } ?: error("model not ready")
    }

    private fun retireEngine(active: Tilawa) {
        if (engine !== active) return
        engine = null
        preparing = null
        ui.launch { runCatching { withTimeoutOrNull(5_000L) { active.dispose() } } }
    }

    // Cache keys from Tilawa 2.4's default lite manifest. This is only a
    // pre-roll hint; the SDK remains responsible for loading its own files.
    private suspend fun hasLocalModel(): Boolean = withContext(Dispatchers.IO) {
        val folder = noBackupFilesDir.resolve("tilawa")
        folder.resolve("tilawa-v3-lite-c16-l256-int8@1/model.onnx").length() == 24869045L &&
            folder.resolve("reference/ref-v3.json").length() == 8517268L
    }

    private fun begin(surah: Int, first: Int, last: Int, pronunciation: Boolean, free: Boolean, silenceSeconds: Int, sound: Boolean, temporary: Boolean, exam: Boolean, resumeOwner: Int) {
        if (!started || closing || !screenInteractive()) {
            signalListener("idle")
            return
        }
        examExited = false
        recordings.stopPlayback()
        verseTools.stop()
        signalListener("loading")
        if (exam) evaluate("window.exam?.message('تهيئة التسميع. قد يحتاج التشغيل الأول إلى تنزيل نموذج التعرّف ومرجع الآيات.')")
        val owner = listenerId
        val debug = applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE != 0
        val startTime = if (debug) android.os.SystemClock.elapsedRealtime() else 0L
        fun timing(stage: String) {
            if (debug) android.util.Log.d("TilawaTiming", "$stage ${android.os.SystemClock.elapsedRealtime() - startTime} ms")
        }
        startJob = ui.launch {
            val input = CompletableDeferred<TilawaSession>()
            var opening: Deferred<Result<Recordings.Capture>>? = null
            var unbound: Recordings.Capture? = null
            try {
                val paused = held?.takeIf { !exam && it.owner == resumeOwner && !it.session.isEnded }
                val clock = RecognitionClock(paused?.offset ?: 0L, !exam)
                val cold = !exam && free && paused == null && engine == null
                suspend fun openMic(early: Boolean = false): Recordings.Capture {
                    currentCoroutineContext().ensureActive()
                    check(started && !closing && screenInteractive() && owner == listenerId)
                    return recordings.listen(input, clock, cold, silenceSeconds, !(exam && temporary), { if (!exam) cues.play(sound) }, { id ->
                        if (stop != null && !examExited && recordings.currentId == id)
                            evaluate("window.silencePause?.(${JSONObject.quote(id)})")
                    }) { if (owner == listenerId) finishSession() }.also {
                        unbound = it
                        timing("capture")
                        if (early && owner == listenerId && finishJob == null) signalListener("capturing",owner)
                    }
                }
                // User-initiated normal reading only. Never capture during a
                // model download or change the start of an exam or held session.
                if (!exam && free && paused == null && (engine != null || hasLocalModel())) {
                    opening = async(start = CoroutineStart.UNDISPATCHED) { runCatching { openMic(early = true) } }
                }
                val active = readyEngine()
                timing("model")
                val policy = if (pronunciation) SessionPolicy(pronunciation = SessionPolicy.Pronunciation.All) else SessionPolicy()
                if (paused == null) dropHeld() else held = null
                val session = paused?.session ?: try {
                    withTimeoutOrNull(20_000L) {
                        if (free) active.startFreeRecitation(policy)
                        else active.startMemorization(Passage(surah, first, last), policy)
                    } ?: error("session startup timeout")
                } catch (failure: Exception) {
                    // A cancelled SDK request may still open a remote session.
                    // Dispose its owner instead of reusing an ambiguous engine.
                    retireEngine(active)
                    throw failure
                }
                timing("session")
                var logFirst = debug
                val collect = ui.launch(start = CoroutineStart.UNDISPATCHED) {
                    try {
                        session.events.collect { event ->
                            if (event is TilawaEvent.Position || event is TilawaEvent.Checker) {
                                if (logFirst && event is TilawaEvent.Position) {
                                    logFirst = false
                                    timing("first-position")
                                }
                                val value = JSONObject(event.json)
                                if (event is TilawaEvent.Position) {
                                    value.put("voiceMs", clock.voiceMs(value.optLong("timeMs")))
                                } else if (value.has("timeMs")) {
                                    value.put("timeMs", clock.recordingMs(value.optLong("timeMs")))
                                }
                                val json = value.toString()
                                evaluate("window.nativeWord?.($owner,${JSONObject.quote(json)})")
                            }
                        }
                    } catch (failure: Exception) {
                        if (failure is CancellationException) throw failure
                        if (!examExited) readerError("توقف المحرك أثناء التسميع. حاول مرة أخرى.")
                        ui.launch { if (owner == listenerId) finishSession() }
                    }
                }
                try {
                    ensureActive()
                    check(started && !closing && screenInteractive())
                    val mic = opening?.await()?.getOrThrow() ?: openMic()
                    currentCoroutineContext().ensureActive()
                    check(started && !closing && screenInteractive() && owner == listenerId)
                    input.complete(session)
                    unbound = null
                    abandonRecognition = {
                        collect.cancel()
                        mic.discardRecognition()
                    }
                    stop = { pause ->
                        val keep = pause && !exam && !closing
                        try {
                            mic.stop(keep) { if (!closing && !exam) ui.launch { cues.play(sound) } }
                            // A stalled event stream must not leave the mic button disabled forever.
                            if (keep && !session.isEnded && !closing) {
                                collect.cancel()
                                check(withTimeoutOrNull(2_000L) { collect.join() } != null) {
                                    "pause event drain timeout"
                                }
                                held = Held(owner, session, clock.sentMs)
                            } else if (withTimeoutOrNull(2_000L) { collect.join() } == null)
                                error("event drain timeout")
                        } catch (failure: Exception) {
                            retireEngine(active)
                            throw failure
                        } finally {
                            abandonRecognition = null
                            collect.cancel()
                            if (held?.session !== session) session.dispose()
                        }
                    }
                    signalListener("active")
                    timing("active")
                    // listenState renders the session's own controls. A global
                    // banner here could move controls on an unrelated panel
                    // after model startup, and temporary tests store no audio.
                } catch (failure: Exception) {
                    collect.cancel()
                    session.dispose()
                    throw failure
                }
            } catch (cancel: CancellationException) {
                // A cancelled SDK deferred is distinct from cancelling this
                // Activity's startup, for which finishSession owns the idle.
                ensureActive()
                signalListener("idle")
                if (!examExited) readerError("تعذّرت تهيئة التسميع. أعد المحاولة.")
            } catch (failure: LinkageError) {
                ensureActive()
                android.util.Log.w("TilawaSession", "Native engine unavailable", failure)
                signalListener("idle")
                if (!examExited) readerError("تعذّر تشغيل محرّك التسميع على هذا الجهاز. يمكنك متابعة القراءة والاستماع.")
            } catch (failure: Exception) {
                ensureActive()
                android.util.Log.w("TilawaSession", "Could not open listener", failure)
                signalListener("idle")
                if (!examExited) readerError("تعذر بدء التسميع. تحقق من الاتصال لتنزيل النموذج ومن إذن الميكروفون.")
            } finally {
                opening?.cancel()
                if (!input.isCompleted) {
                    input.cancel()
                    unbound?.discardRecognition()
                }
            }
        }
    }

    private fun finishSession(background: Boolean = false, pause: Boolean = false) {
        if (background && permissionAction != null) {
            permissionAction = null
            signalListener("idle")
            return
        }
        if (finishJob?.isCompleted == false) return
        val startup = startJob
        val close = stop
        stop = null
        if (close == null && startup?.isCompleted != false) return
        // Stop capture natively even if Android suspends WebView timers. Deliver
        // the pause intent before stopping in one ordered JS call on return.
        val owner = listenerId
        signalListener("stopping", owner, background)
        val finishing = ui.launch(start = CoroutineStart.LAZY) {
            try {
                if (close == null) {
                    startup?.cancel()
                    // A vendor AudioRecord or SDK start can ignore cancellation.
                    // The cancelled owner cannot publish a capture or events.
                    if (withTimeoutOrNull(2_500L) { startup?.join() } == null) {
                        if (startJob === startup) startJob = null
                        engine?.let(::retireEngine)
                    }
                } else close(pause || background)
            } catch (cancel: CancellationException) {
                throw cancel
            } catch (_: Exception) {
                if (!examExited) readerError("أُوقف التسميع. تعذر إنهاء نتيجة الجلسة.")
            } finally {
                // Clear the previous owner before announcing availability.
                if (finishJob === coroutineContext[Job]) finishJob = null
                signalListener("idle", owner)
                if (!closing) web.post { offerUpdate() }
            }
        }
        finishJob = finishing
        finishing.start()
    }

    @Deprecated("Android activity back fallback for the local reader")
    override fun onBackPressed() {
        // A final back press can destroy the WebView. Wait for the synchronous
        // save bridge before leaving, but keep normal panel back presses cheap.
        web.evaluateJavascript("window.closeOpenPanel?.() || (window.flushReaderSave?.(), false)") { handled ->
            if (handled != "true" && !closing && !isFinishing) super.onBackPressed()
        }
    }

    override fun onStart() {
        super.onStart()
        started = true
        web.keepScreenOn = keepReaderAwake
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            runPermissionAction()
        }
    }

    override fun onStop() {
        started = false
        web.keepScreenOn = false
        recordings.stopPlayback()
        verseTools.cancelImage()
        finishSession(background = true)
        super.onStop()
    }

    override fun onDestroy() {
        closing = true
        backupPanel.watch(false)
        backups.dismissStaleDialog()
        preparing?.cancel()
        verseTools.close()
        dropHeld()
        finishSession()
        ui.launch {
            finishJob?.join()
            try { runCatching { withTimeoutOrNull(5_000L) { engine?.dispose() } } } finally { ui.cancel() }
        }
        web.removeJavascriptInterface("Host")
        (web.parent as? FrameLayout)?.removeView(web)
        web.destroy()
        super.onDestroy()
    }

    override fun onRequestPermissionsResult(code: Int, permissions: Array<out String>, results: IntArray) {
        super.onRequestPermissionsResult(code, permissions, results)
        if (code == 78) {
            requestingNotifications = false
            notifyDownload()
            offerUpdate()
        }
        if (code != 1 || permissionAction == null) return
        if (results.firstOrNull() == PackageManager.PERMISSION_GRANTED) {
            if (started) runPermissionAction()
        } else {
            permissionAction = null
            signalListener("idle")
            readerError("امنح إذن الميكروفون من إعدادات الهاتف لتشغيل التسميع.")
        }
    }

    private fun runPermissionAction() {
        val action = permissionAction
        permissionAction = null
        action?.invoke()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        backups.saveState(outState)
    }

    private companion object {
        const val ASSET_HOST = "appassets.androidplatform.net"
        val SCAN_ASSET = Regex("prints/(hafs-old|tajweed-old)/[0-9]{3}\\.jpg")
        val PREVIEW = Regex("previews/[a-z-]{1,20}\\.png")
        val PRINT_ASSET = Regex("prints/[a-z-]{1,20}/[0-9]{3}\\.svg")
        val CLASSIC_ASSET = Regex("pages/classic(-color)?/[0-9]{3}\\.svg")
        val PAGE_ASSET = Regex("pages/(hafs|tajweed|mono)/[0-9]{3}\\.svg")
    }

    @Deprecated("Android platform activity result callback")
    override fun onActivityResult(request: Int, result: Int, data: Intent?) {
        super.onActivityResult(request, result, data)
        if (request == UpdateTransfer.INSTALL_PERMISSION) {
            ReaderJobs.resumeAfterPermission(this)
            offerUpdate()
            return
        }
        recordings.result(request, result, data)
        backups.result(request, result, data)
    }
}
