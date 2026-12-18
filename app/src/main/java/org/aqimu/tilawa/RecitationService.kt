package org.aqimu.tilawa

import android.app.*
import android.content.*
import android.media.*
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.*
import org.json.JSONArray
import org.json.JSONObject
import java.lang.ref.WeakReference
import kotlin.math.roundToInt

/** Playback survives Activity destruction, not process death. The service owns both
 * the selection and repeats so a sleeping WebView never drives the playback clock. */
class RecitationService : Service() {
    private class Playlist(data: JSONObject) {
        var id = data.getInt("id")
        var source = data.getString("source")
        var label = data.optString("label",source).take(128)
        val chapter = RecitationFiles.chapter(source)
        val queue = RecitationQueue(data.optJSONArray("keys")?.let { keys ->
            require(keys.length() in 1..6236)
            List(keys.length()) { keys.getString(it) }
        } ?: listOf(data.getString("key")))
        val credited = mutableSetOf<String>()
        var speed = 1f
        var delay = 0
        var offlineOnly = false
        var paused = data.optBoolean("paused",false)
        var kind = if (paused) "paused" else "loading"
        var previousKey: String? = null
        fun configure(data: JSONObject) {
            val voice = data.optString("source",source)
            require(voice in RecitationCache.ids && RecitationFiles.chapter(voice) == chapter)
            source = voice
            label = data.optString("label",label).take(128)
            speed = (data.optDouble("speed",speed.toDouble()) * 10).roundToInt().coerceIn(3,20)/10f
            delay = data.optInt("delay",delay).coerceIn(0,10)
            offlineOnly = data.optBoolean("offlineOnly",offlineOnly)
            queue.each = if (chapter) 1 else data.optInt("each",queue.each).coerceIn(0,5)
            queue.count = data.optInt("count",queue.count).coerceIn(0,5)
        }
        init {
            val pattern = Regex("[1-9][0-9]{0,2}:[1-9][0-9]{0,2}")
            require(queue.keys.all { pattern.matches(it) && (!chapter || it.endsWith(":1")) })
            configure(data)
        }
        fun settings(): JSONObject = JSONObject().put("each",queue.each).put("count",queue.count)
            .put("delay",delay).put("speed",speed.toDouble()).put("offlineOnly",offlineOnly)
        fun snapshot(): JSONObject = settings().put("key",queue.key).put("keys",JSONArray(queue.keys))
            .put("label",label).put("source",source).put("id",id).put("kind",kind)
        fun title() = if (chapter) "سورة "+queue.key.substringBefore(':')
            else "سورة "+queue.key.substringBefore(':')+" • آية "+queue.key.substringAfter(':')
        fun reply(kind:String, value:String = "") = bridge?.get()?.playbackReply(id, kind, value)
    }

    // Commands, callbacks and request ownership all live on the main looper.
    // A pending request can be cancelled even before Android dispatches onStartCommand.
    companion object {
        private const val CHANNEL = "recitation"
        private const val NOTE = 81
        private var bridge: WeakReference<VerseTools>? = null
        private var service: RecitationService? = null
        private var pending: Playlist? = null

        internal fun begin(c: Context, owner: VerseTools, data: JSONObject) {
            val p = Playlist(data)
            cancel()
            bridge = WeakReference(owner)
            pending = p
            try {
                c.startForegroundService(Intent(c,RecitationService::class.java).setAction("start"))
            } catch (e: Exception) { pending = null; throw e }
        }
        internal fun attach(owner: VerseTools, id: Int) {
            bridge = WeakReference(owner)
            (pending ?: service?.current)?.let { it.id = id; owner.restore(it.snapshot()) }
        }
        internal fun detach(owner: VerseTools) {
            if (bridge?.get() === owner) bridge = null
        }
        internal fun cancel() {
            pending?.reply("stopped")
            pending = null
            service?.finish("stopped")
        }
        internal fun control(action:String, data:JSONObject) {
            val p = pending
            if (p == null) service?.command(action,data)
            else when(action) {
                "configure" -> p.configure(data)
                "pause", "resume" -> { p.paused = action == "pause"; p.kind = if (p.paused) "paused" else "loading" }
                "next", "previous" -> p.queue.move(if (action=="next") 1 else -1)
            }
        }
    }

    private val main = Handler(Looper.getMainLooper())
    private val worker = HandlerThread("RecitationAudio")
    private lateinit var audio: Handler
    private lateinit var session: MediaSession
    private val manager by lazy { getSystemService(AudioManager::class.java) }
    private val attributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()
    private var current: Playlist? = null
    private var focus: AudioFocusRequest? = null
    private var resumeOnGain = false
    private var position = 0L
    private var positionAt = 0L
    private enum class Adjustment(val label: String) {
        SPEED("السرعة"), VERSE("تكرار الآية"), RANGE("تكرار المقطع"), GAP("الفاصل")
    }
    private var adjustment: Adjustment? = null
    private var duration = -1L
    private var ready = false
    private var promoted = false
    private var mostRecentStart = 0
    private var wake: PowerManager.WakeLock? = null
    @Volatile private var token: Any? = null
    private var playerToken: Any? = null
    private var player: MediaPlayer? = null // worker looper only
    private val timeout = Runnable { if (!ready) finish("failed") }
    private val gap = Runnable { if (current?.paused == false) prepare() }

    private val disconnect = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) command("pause")
        }
    }
    private val actions = object : MediaSession.Callback() {
        override fun onMediaButtonEvent(mediaButtonIntent: Intent): Boolean {
            // Framework treats BUFFERING as stopped for headset toggles. The
            // first tap during preparation or a gap must pause rather than play.
            val key = androidx.core.content.IntentCompat.getParcelableExtra(
                mediaButtonIntent,Intent.EXTRA_KEY_EVENT,android.view.KeyEvent::class.java)
            // The second notification row repurposes only the touch slots.
            // Physical headset keys always navigate the actual playlist.
            if (key != null && (key.keyCode == android.view.KeyEvent.KEYCODE_MEDIA_NEXT ||
                key.keyCode == android.view.KeyEvent.KEYCODE_MEDIA_PREVIOUS)) {
                if (key.action == android.view.KeyEvent.ACTION_DOWN && key.repeatCount == 0)
                    command(if (key.keyCode == android.view.KeyEvent.KEYCODE_MEDIA_NEXT) "next" else "previous")
                return true
            }
            if (key != null && (key.keyCode == android.view.KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE ||
                key.keyCode == android.view.KeyEvent.KEYCODE_HEADSETHOOK)) {
                if (key.action == android.view.KeyEvent.ACTION_DOWN && key.repeatCount == 0)
                    command(if (current?.paused == false) "pause" else "resume")
                return true
            }
            return super.onMediaButtonEvent(mediaButtonIntent)
        }
        override fun onPause() = command("pause")
        override fun onPlay() = command("resume")
        override fun onStop() = command("stop")
        override fun onSkipToNext() = command("next")
        override fun onSkipToPrevious() = command("previous")
        override fun onSeekTo(pos: Long) {
            if (!ready || duration <= 0) return
            position = pos.coerceIn(0,duration)
            positionAt = SystemClock.elapsedRealtime()
            val at = position
            withPlayer { it.seekTo(at, MediaPlayer.SEEK_CLOSEST) }
            publish()
        }
        override fun onCustomAction(action:String, extras:Bundle?) = command(action)
    }

    override fun onCreate() {
        super.onCreate()
        worker.start()
        audio = Handler(worker.looper)
        session = MediaSession(this,"Recitation").also {
            it.setCallback(actions,main)
            it.setSessionActivity(options())
            it.setPlaybackToLocal(attributes)
        }
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL,"الاستماع",NotificationManager.IMPORTANCE_LOW).apply { setSound(null,null) })
        registerReceiver(disconnect,IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY))
    }
    override fun onBind(intent: Intent?) = null
    override fun onStartCommand(intent: Intent?, flags:Int, startId:Int): Int {
        mostRecentStart = startId
        val action = intent?.action
        val p = pending
        if (action == "start" && p != null) {
            pending = null
            service = this
            current = p
            adjustment = null
            session.isActive = true
            try {
                publish()
                if (!p.paused) {
                    if (acquire()) prepare(announce = false) else finish("failed")
                }
            } catch (_: Exception) { finish("failed") }
        } else if (current == null) {
            // The user can cancel before the system dispatches a foreground
            // start. Honour the start contract without opening a player/session.
            if (action == "start") {
                startForeground(NOTE,Notification.Builder(this,CHANNEL)
                    .setSmallIcon(R.drawable.recitation_icon).setContentTitle("الاستماع")
                    .setOnlyAlertOnce(true).build())
                stopForeground(STOP_FOREGROUND_REMOVE)
            }
            stopSelf(startId)
        }
        else if (action != null) command(action)
        return START_NOT_STICKY
    }

    private fun acquire(): Boolean {
        if (focus != null) return true
        lateinit var request: AudioFocusRequest
        request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(attributes).setWillPauseWhenDucked(true)
            .setOnAudioFocusChangeListener({ change ->
                if (focus === request) when (change) {
                    AudioManager.AUDIOFOCUS_GAIN -> if (resumeOnGain) command("resume")
                    AudioManager.AUDIOFOCUS_LOSS -> command("pause")
                    AudioManager.AUDIOFOCUS_LOSS_TRANSIENT, AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK ->
                        if (current?.paused == false) pause(transient = true)
                }
            },main).build()
        if (manager.requestAudioFocus(request) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) return false
        focus = request
        return true
    }
    private fun abandon() {
        resumeOnGain = false
        val request = focus ?: return
        focus = null
        manager.abandonAudioFocusRequest(request)
    }

    private fun command(action:String, data:JSONObject? = null) {
        val p = current ?: return
        when (action) {
            "pause" -> pause(false)
            "resume" -> if (p.paused) {
                if (!acquire()) return
                p.paused = false
                resumeOnGain = false
                if (ready) startMedia()
                else if (token == null) prepare()
                else publish()
            }
            "stop" -> finish("stopped")
            "next","previous" -> if (p.queue.move(if (action == "next") 1 else -1)) prepare()
            "configure" -> if (data != null) {
                val old = p.source
                val before = p.speed
                p.configure(data)
                if (old != p.source) prepare()
                else if (before != p.speed && ready && !p.paused) startMedia()
            }
            "tune" -> {
                adjustment = when (adjustment) {
                    null, Adjustment.GAP -> Adjustment.SPEED
                    Adjustment.SPEED -> if (p.chapter) Adjustment.RANGE else Adjustment.VERSE
                    Adjustment.VERSE -> Adjustment.RANGE
                    Adjustment.RANGE -> Adjustment.GAP
                }
                publish()
            }
            "transport" -> { adjustment = null; publish() }
            "less", "more" -> {
                val delta = if (action == "less") -1 else 1
                fun repeat(value: Int) = ((if (value == 0) 6 else value) + delta).coerceIn(1,6) % 6
                when (adjustment) {
                    null -> return
                    Adjustment.SPEED -> p.speed = ((p.speed*10).roundToInt() + delta).coerceIn(3,20)/10f
                    Adjustment.VERSE -> p.queue.each = repeat(p.queue.each)
                    Adjustment.RANGE -> p.queue.count = repeat(p.queue.count)
                    Adjustment.GAP -> p.delay = (p.delay + delta).coerceIn(0,10)
                }
                bridge?.get()?.settings(p.settings())
                if (adjustment == Adjustment.SPEED && ready && !p.paused) startMedia() else publish()
            }
        }
    }

    private fun pause(transient:Boolean) {
        val p = current ?: return
        if (!transient) abandon()
        if (p.paused) return
        resumeOnGain = transient
        p.paused = true
        if (ready) withPlayer { m ->
            m.pause()
            val at = m.currentPosition.toLong()
            onCurrent(m) { position = at; if (p.paused) publish() }
        }
        releaseWake()
        publish()
    }

    private fun releaseWake() {
        wake?.let { if (it.isHeld) it.release() }
        wake = null
    }
    private fun guardTransition(ms: Long) {
        releaseWake()
        wake = getSystemService(PowerManager::class.java)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "tilawa:between-verses").apply {
                setReferenceCounted(false)
                acquire(ms)
            }
    }

    private fun clearMedia() {
        token = null
        ready = false
        position = 0L
        duration = -1L
        main.removeCallbacks(timeout)
        main.removeCallbacks(gap)
        releaseWake()
        audio.post { val old = player; player = null; runCatching { old?.release() } }
    }

    // Never perform MediaPlayer I/O or release on the UI thread. A callback from a
    // superseded voice/skip cannot start audio or update the new selection.
    private fun onCurrent(m: MediaPlayer, body: () -> Unit) {
        val owner = playerToken
        if (owner != null && player === m) main.post { if (token === owner) body() }
    }
    private fun withPlayer(block: (MediaPlayer) -> Unit) {
        val owner = token ?: return
        audio.post {
            if (owner !== token) return@post
            val m = player ?: return@post
            try { block(m) } catch (_: Exception) { onCurrent(m) { finish("failed") } }
        }
    }
    private fun prepare(announce:Boolean = true) {
        val p = current ?: return
        clearMedia()
        if (announce) publish()
        if (p.paused) return
        guardTransition(21_000L)
        main.postDelayed(timeout,20_000L)
        val owner = Any()
        token = owner
        val key = p.queue.key
        val source = p.source
        val offline = p.offlineOnly
        audio.post {
            if (owner !== token) return@post
            try {
                val path = RecitationCache.playback(applicationContext,source,key)
                if (offline && !path.startsWith("/")) {
                    main.post { if (token === owner) finish("failed","التلاوة غير محمّلة. فعّل التشغيل عبر الإنترنت أو نزّلها أولاً.") }
                    return@post
                }
                if (owner !== token) return@post
                val media = MediaPlayer()
                player = media
                playerToken = owner
                media.setAudioAttributes(attributes)
                media.setWakeMode(applicationContext,PowerManager.PARTIAL_WAKE_LOCK)
                media.setOnPreparedListener { m ->
                    val length = runCatching { m.duration.toLong() }.getOrDefault(-1L)
                    onCurrent(m) {
                        main.removeCallbacks(timeout)
                        duration = length
                        ready = true
                        if (!p.paused) startMedia() else publish()
                    }
                }
                media.setOnCompletionListener { m -> onCurrent(m) { complete() } }
                media.setOnErrorListener { m,_,_ -> onCurrent(m) { finish("failed") }; true }
                media.setDataSource(path)
                if (token === owner) media.prepareAsync()
            } catch (_: Exception) { main.post { if (token === owner) finish("failed") } }
        }
    }

    private fun startMedia() {
        val p = current ?: return
        val rate = p.speed
        withPlayer { m ->
            // playbackParams alone can start the codec without reporting a
            // started PlayerBase to Android. Media keys then have no owner.
            if (!m.isPlaying) m.start()
            if (m.playbackParams.speed != rate)
                m.playbackParams = PlaybackParams().allowDefaults().setPitch(1f).setSpeed(rate)
            val at = m.currentPosition.toLong()
            onCurrent(m) {
                releaseWake()
                position = at
                positionAt = SystemClock.elapsedRealtime()
                if (!p.paused) publish()
            }
        }
    }
    private fun complete() {
        val p = current ?: return
        clearMedia()
        if (!p.chapter || p.credited.add(p.queue.key)) p.reply("credited",p.queue.key)
        if (!p.queue.advance()) { finish("ended"); return }
        if (p.delay == 0 || p.paused) { prepare(); return }
        guardTransition(p.delay*1000L + 1000L)
        publish()
        main.postDelayed(gap,p.delay*1000L)
    }

    private fun options(): PendingIntent = PendingIntent.getActivity(this,0,
        Intent(this,MainActivity::class.java).setAction("org.aqimu.tilawa.PLAYBACK_OPTIONS")
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP),
        PendingIntent.FLAG_IMMUTABLE)

    // Android exempts notifications associated with active media sessions.
    @android.annotation.SuppressLint("MissingPermission")
    private fun publish() {
        val p = current ?: return
        val kind = when {
            p.paused -> "paused"
            ready -> "playing"
            else -> "loading"
        }
        if (kind != p.kind || p.previousKey != p.queue.key) {
            p.kind = kind
            p.previousKey = p.queue.key
            p.reply(kind,p.queue.key)
        }
        val state = when (kind) {
            "paused" -> PlaybackState.STATE_PAUSED
            "playing" -> PlaybackState.STATE_PLAYING
            else -> PlaybackState.STATE_BUFFERING
        }
        val tuning = adjustment
        val navigation = if (tuning == null) PlaybackState.ACTION_SKIP_TO_NEXT or
            PlaybackState.ACTION_SKIP_TO_PREVIOUS else 0L
        fun times(n: Int) = if (n == 0) "∞" else n.toString()
        val title = when (tuning) {
            null -> p.title()
            Adjustment.SPEED -> "السرعة  ${p.speed}×"
            Adjustment.VERSE -> "تكرار الآية  ${times(p.queue.each)}"
            Adjustment.RANGE -> "تكرار المقطع  ${times(p.queue.count)}"
            Adjustment.GAP -> "الفاصل  ${p.delay} ث"
        }
        val byline = if (tuning == null) p.label else p.title()+" • "+p.label
        val built = PlaybackState.Builder()
            .setActions(PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or
                PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_STOP or
                navigation or
                (if (ready && duration > 0) PlaybackState.ACTION_SEEK_TO else 0L))
            .setState(state,position,if (state == PlaybackState.STATE_PLAYING) p.speed else 0f,
                if (state == PlaybackState.STATE_PLAYING) positionAt else SystemClock.elapsedRealtime())
        if (tuning == null) built.addCustomAction("stop","إيقاف التلاوة",R.drawable.recitation_stop)
        else built.addCustomAction("less","تقليل "+tuning.label,R.drawable.recitation_less)
            .addCustomAction("more","زيادة "+tuning.label,R.drawable.recitation_more)
            .addCustomAction("transport","عودة إلى التحكم",R.drawable.recitation_back)
        val tuneTitle = if (tuning == null) "ضبط التلاوة" else "الإعداد التالي"
        built.addCustomAction("tune",tuneTitle,R.drawable.recitation_speed)
        session.setPlaybackState(built.build())
        session.setMetadata(MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE,title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST,byline)
            .putLong(MediaMetadata.METADATA_KEY_DURATION,duration).build())
        val notification = Notification.Builder(this,CHANNEL)
            .setSmallIcon(R.drawable.recitation_icon).setContentTitle(title).setContentText(byline)
            .setVisibility(Notification.VISIBILITY_PUBLIC).setCategory(Notification.CATEGORY_TRANSPORT)
            .setContentIntent(options()).setShowWhen(false).setOnlyAlertOnce(true)
            .setOngoing(!p.paused)
            .setStyle(Notification.MediaStyle().setMediaSession(session.sessionToken).setShowActionsInCompactView(0,1,2))
        fun add(icon:Int, label:String, action:String) {
            val intent = PendingIntent.getService(this,0,Intent(this,RecitationService::class.java)
                .setAction(action),PendingIntent.FLAG_IMMUTABLE)
            notification.addAction(Notification.Action.Builder(android.graphics.drawable.Icon.createWithResource(this,icon),
                label,intent).build())
            if (action == "stop") notification.setDeleteIntent(intent)
        }
        if (tuning == null) add(android.R.drawable.ic_media_previous,"السابق","previous")
        else add(R.drawable.recitation_less,"تقليل "+tuning.label,"less")
        if (p.paused) add(android.R.drawable.ic_media_play,"متابعة","resume")
        else add(android.R.drawable.ic_media_pause,"إيقاف مؤقت","pause")
        if (tuning == null) {
            add(android.R.drawable.ic_media_next,"التالي","next")
            add(R.drawable.recitation_stop,"إيقاف","stop")
        } else {
            add(R.drawable.recitation_more,"زيادة "+tuning.label,"more")
            add(R.drawable.recitation_back,"عودة إلى التحكم","transport")
        }
        add(R.drawable.recitation_speed,tuneTitle,"tune")
        if (!promoted) {
            startForeground(NOTE,notification.build())
            promoted = true
        } else getSystemService(NotificationManager::class.java).notify(NOTE,notification.build())
    }

    private fun finish(kind:String, value:String = "") {
        val p = current ?: return
        current = null
        if (service === this) service = null
        clearMedia()
        abandon()
        session.isActive = false
        session.setPlaybackState(PlaybackState.Builder().setState(PlaybackState.STATE_STOPPED,0,0f).build())
        stopForeground(STOP_FOREGROUND_REMOVE)
        promoted = false
        p.reply(kind,if (value.isEmpty() && kind=="failed") "تعذّر تشغيل التلاوة. تحقّق من الإنترنت أو غيّر القارئ." else value)
        stopSelf(mostRecentStart)
    }

    override fun onDestroy() {
        finish("stopped")
        unregisterReceiver(disconnect)
        session.release()
        worker.quitSafely()
        super.onDestroy()
    }
}
