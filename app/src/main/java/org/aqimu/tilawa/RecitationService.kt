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
import kotlinx.coroutines.*

/** Playback survives Activity destruction, not process death. The service owns both
 * the selection and repeats so a sleeping WebView never drives the playback clock. */
class RecitationService : Service() {
    private class Playlist(data: JSONObject) {
        var id = data.getInt("id")
        var source = data.getString("source")
        var label = data.optString("label",source).take(128)
        val segmented = data.has("breaks")
        val queue = RecitationQueue(data.optJSONArray("keys")?.let { keys ->
            require(keys.length() in 1..RecitationQueue.LIMIT)
            List(keys.length()) { keys.getString(it) }
        } ?: listOf(data.getString("key")), if (!segmented) emptySet() else {
            val points = data.getJSONArray("breaks")
            require(points.length() <= RecitationQueue.LIMIT)
            buildSet {
                for (i in 0 until points.length()) {
                    val index = points.get(i)
                    require(index is Int && add(index))
                }
            }
        })
        // Sparse changes keep a full khatma compact. The service owns the
        // schedule even while the WebView is suspended or recreated.
        private val voices = java.util.TreeMap<Int, String>()
        private val labels = mutableMapOf<String,String>()
        private var verseRepeats = 1
        fun voiceAt(index: Int) = voices.floorEntry(index)?.value ?: source
        fun selectVoice() {
            val id = voices.floorEntry(queue.index)?.value ?: return
            source = id
            label = labels.getValue(id)
            queue.each = verseRepeats
        }
        var uid = data.optString("uid").takeIf { segmented && playlistId.matches(it) }
        var offset = 0L
        var speed = 1f
        var delay = 0
        var offlineOnly = false
        var paused = data.optBoolean("paused",false)
        var kind = if (paused) "paused" else "loading"
        var previousIndex = -1
        fun configure(data: JSONObject) {
            val voice = data.optString("source",source)
            require(voice in RecitationCache.ids)
            if (voice != source && voices.isNotEmpty()) {
                voices[queue.index] = voice
                labels[voice] = data.optString("label",voice).take(128)
            }
            source = voice
            label = data.optString("label",label).take(128)
            speed = (data.optDouble("speed",speed.toDouble()) * 10).roundToInt().coerceIn(3,20)/10f
            delay = data.optInt("delay",delay).coerceIn(0,10)
            offlineOnly = data.optBoolean("offlineOnly",offlineOnly)
            verseRepeats = data.optInt("each",verseRepeats).coerceIn(0,5)
            queue.each = verseRepeats
            queue.count = data.optInt("count",queue.count).coerceIn(0,5)
        }
        init {
            val pattern = Regex("[1-9][0-9]{0,2}:[1-9][0-9]{0,2}")
            data.optJSONArray("voices")?.let { rows ->
                require(uid != null && rows.length() in 1..2000)
                val names = data.getJSONObject("voiceLabels")
                for (n in 0 until rows.length()) {
                    val row = rows.getJSONArray(n)
                    val start = row.getInt(0)
                    val id = row.getString(1)
                    require(start in queue.keys.indices && id in RecitationFiles.ids && voices.put(start,id)==null)
                    labels[id] = names.getString(id).take(128)
                }
                require(voices.firstKey()==0)
            }
            require(queue.keys.all { pattern.matches(it) })
            configure(data)
            if (uid != null) {
                require(queue.move(data.optInt("index",0)) && queue.key == data.getString("key"))
                selectVoice()
                require(source == data.getString("source"))
                offset = data.optLong("offset",0L).coerceIn(0L,Int.MAX_VALUE.toLong())
            }
        }
        fun settings(): JSONObject = JSONObject().put("each",verseRepeats).put("scheduled",voices.isNotEmpty()).put("count",queue.count)
            .put("delay",delay).put("speed",speed.toDouble()).put("offlineOnly",offlineOnly)
        fun snapshot(): JSONObject = settings().put("key",queue.key).put("keys",JSONArray(queue.keys))
            .put("label",label).put("source",source).put("id",id).put("kind",kind)
            .put("index",queue.index).also { if (segmented) it.put("breaks",JSONArray(queue.breaks)) }
        fun title() = "سورة "+queue.key.substringBefore(':')+" • آية "+queue.key.substringAfter(':')
        fun reply(kind:String, value:String = "") = bridge?.get()?.playbackReply(id, kind, value)
    }

    // Commands, callbacks and request ownership all live on the main looper.
    // A pending request can be cancelled even before Android dispatches onStartCommand.
    companion object {
        private const val CHANNEL = "recitation"
        private const val NOTE = 81
        private val playlistId = Regex("[0-9a-f]{32}")
        private fun positions(c: Context) = c.getSharedPreferences("playlist_positions", Context.MODE_PRIVATE)
        internal fun playlistPosition(c: Context, uid: String): String =
            if (playlistId.matches(uid)) positions(c).getString(uid,"").orEmpty() else ""
        internal fun forgetPlaylist(c: Context, uid: String) {
            if (!playlistId.matches(uid)) return
            pending?.takeIf { it.uid == uid }?.uid = null
            service?.current?.takeIf { it.uid == uid }?.uid = null
            positions(c).edit().remove(uid).apply()
        }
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
                "configure" -> {
                    val old = p.source
                    p.configure(data)
                    if (old != p.source) p.offset = 0L
                }
                "pause", "resume" -> { p.paused = action == "pause"; p.kind = if (p.paused) "paused" else "loading" }
                "next", "previous" -> if (p.queue.move(if (action=="next") 1 else -1)) { p.offset = 0L; p.selectVoice() }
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
    private var clock: ChapterClock? = null
    private var verseStart = 0L
    private var position = 0L
    private var positionAt = 0L
    private var duration = -1L
    private var ready = false
    private var promoted = false
    private var mostRecentStart = 0
    private var wake: PowerManager.WakeLock? = null
    @Volatile private var token: Any? = null
    private var appliedSpeed = 1f // worker looper, reset for every new source
    private var playerToken: Any? = null
    private var player: MediaPlayer? = null // worker looper only
    private val downloads = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var saving: Job? = null
    private val prepareTimeoutMs = 35_000L
    private val timeout = Runnable { if (!ready) finish("failed") }
    private val spacing = RecitationGap()
    private val gap = Runnable {
        spacing.clear()
        if (current?.paused == false && ready) startMedia()
    }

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
            if (!ready || spacing.pending || duration <= 0) return
            position = pos.coerceIn(0,duration)
            positionAt = SystemClock.elapsedRealtime()
            val at = verseStart + position
            scheduleBoundary(position)
            current?.let { remember(it, position) }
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
                val remaining = spacing.remaining(SystemClock.uptimeMillis())
                when {
                    token == null -> prepare(waitMs = remaining)
                    remaining > 0L -> {
                        guardTransition(prepareTimeoutMs + 1000L)
                        scheduleGap(remaining)
                        publish()
                    }
                    ready -> startMedia()
                    else -> { guardTransition(prepareTimeoutMs + 1000L); publish() }
                }
            }
            "stop" -> finish("stopped")
            "next","previous" -> if (p.queue.move(if (action == "next") 1 else -1)) {
                p.offset = 0L
                prepare()
            }
            "configure" -> if (data != null) {
                val old = p.source
                val before = p.speed
                p.configure(data)
                if (old != p.source) {
                    p.offset = 0L
                    prepare(waitMs = spacing.remaining(SystemClock.uptimeMillis()))
                }
                else if (before != p.speed && ready && !p.paused) startMedia()
            }

        }
    }

    private fun pause(transient:Boolean) {
        val p = current ?: return
        if (!transient) abandon()
        if (p.paused) return
        resumeOnGain = transient
        position = estimatedPosition(p)
        p.paused = true
        main.removeCallbacks(boundary)
        remember(p, position)
        if (spacing.pending) {
            main.removeCallbacks(gap)
            spacing.freeze(SystemClock.uptimeMillis())
        } else if (ready) withPlayer { m ->
            m.pause()
            val at = m.currentPosition.toLong()
            onCurrent(m) { position = (at - verseStart).coerceAtLeast(0); if (p.paused) { remember(p, position); publish() } }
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

    // Queue index identifies the exact item even when a verse is repeated.
    // The service, not the WebView, owns headset/notification stops as well.
    private fun estimatedPosition(p: Playlist): Long {
        if (!ready) return p.offset
        if (p.paused || spacing.pending || positionAt == 0L) return position
        val delta = ((SystemClock.elapsedRealtime() - positionAt) * p.speed).toLong()
        return (position + delta).coerceAtMost(if (duration > 0) duration else Long.MAX_VALUE)
    }
    private fun remember(p: Playlist, ms: Long) {
        val uid = p.uid ?: return
        val saved = JSONObject().put("index", p.queue.index).put("key", p.queue.key)
            .put("source", p.source).put("offset", ms.coerceAtLeast(0L))
        positions(this).edit().putString(uid, saved.toString()).apply()
    }
    // Prepare only the immediately adjacent chapter, during the final verse.
    // The worker owns both players. A prefetched decoder never starts on its own.
    private class Warm(val path: String, val media: MediaPlayer, var ready: Boolean = false)
    private var warm: Warm? = null
    private fun discardWarm() {
        val old = warm
        warm = null
        runCatching { old?.media?.release() }
    }
    private fun primeNext(p: Playlist) {
        val i = p.queue.index + 1
        if (p.queue.each != 1 || i in p.queue.breaks || p.delay != 0) return
        val key = p.queue.keys.getOrNull(i) ?: return
        if (key != (p.queue.key.substringBefore(':').toInt()+1).toString()+":1") return
        val source = p.voiceAt(i)
        val owner = token ?: return
        val offline = p.offlineOnly
        audio.post {
            if (owner !== token || warm != null) return@post
            try {
                val path = RecitationCache.playback(applicationContext,source,key)
                if (owner !== token || offline && !path.startsWith("/")) return@post
                val m = MediaPlayer()
                val next = Warm(path,m)
                warm = next
                m.setAudioAttributes(attributes)
                m.setOnPreparedListener { next.ready = true }
                m.setOnErrorListener { _,_,_ -> if (warm === next) discardWarm(); true }
                m.setDataSource(path)
                m.prepareAsync()
            } catch (_: Exception) { discardWarm() }
        }
    }

    private fun clearMedia(keepWarm: Boolean = false) {
        main.removeCallbacks(boundary)
        saving?.cancel()
        saving = null
        clock = null
        positionAt = 0L
        token = null
        ready = false
        position = 0L
        duration = -1L
        main.removeCallbacks(timeout)
        main.removeCallbacks(gap)
        spacing.clear()
        releaseWake()
        audio.post {
            val old = player
            player = null
            runCatching { old?.release() }
            if (!keepWarm) discardWarm()
        }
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
    private fun scheduleGap(waitMs: Long) {
        if (waitMs <= 0L) return
        val now = SystemClock.uptimeMillis()
        spacing.start(waitMs, now)
        if (current?.paused == true) spacing.freeze(now)
        else main.postAtTime(gap, now + waitMs)
    }

    private fun downloadThenPlay(owner: Any, source: String, chapter: String) {
        if (token !== owner) return
        // Transfer duration is independent of the decoder preparation deadline.
        main.removeCallbacks(timeout)
        guardTransition(15 * 60_000L)
        saving = downloads.launch {
            try {
                withTimeout(15 * 60_000L) {
                    RecitationCache.ensure(applicationContext,source,"$chapter:1")
                }
                ContentJobs.playbackStored(applicationContext,source,chapter)
                if (token !== owner) return@launch
                saving = null
                prepare(waitMs = spacing.remaining(SystemClock.uptimeMillis()))
            } catch (e: Exception) {
                if (token !== owner || !isActive) return@launch
                finish("failed", if (e.message.orEmpty().contains("ENOSPC")) "مساحة الجهاز غير كافية لتنزيل السورة."
                    else "تعذّر تنزيل السورة. تحقّق من الاتصال ثم أعد التشغيل.")
            }
        }
        publish()
    }

    private fun prepare(announce:Boolean = true, waitMs: Long = 0L, adjacent: Boolean = false) {
        val p = current ?: return
        p.selectVoice()
        clearMedia(keepWarm = adjacent && !p.paused)
        remember(p, p.offset)
        scheduleGap(waitMs)
        if (announce) publish()
        if (p.paused) return
        guardTransition(prepareTimeoutMs + 1000L)
        main.postDelayed(timeout, prepareTimeoutMs)
        val owner = Any()
        token = owner
        val key = p.queue.key
        val source = p.source
        val offline = p.offlineOnly
        val offset = p.offset
        audio.post {
            if (owner !== token) return@post
            try {
                val chapter = key.substringBefore(':')
                val verse = key.substringAfter(':').toInt()
                val times = assets.open("reciters/$source.clock").use { ChapterClock.read(it, chapter.toInt()) }
                require(verse in 1..times.count)
                val start = times.startMs(verse).toLong()
                val path = RecitationCache.playback(applicationContext,source,"$chapter:1")
                if (offline && !path.startsWith("/")) {
                    main.post { downloadThenPlay(owner,source,chapter) }
                    return@post
                }
                if (owner !== token) return@post
                if (warm?.path != path) discardWarm()
                val next = warm
                warm = null
                val media = next?.media ?: MediaPlayer()
                player = media
                appliedSpeed = 1f
                playerToken = owner
                if (next == null) media.setAudioAttributes(attributes)
                media.setWakeMode(applicationContext,PowerManager.PARTIAL_WAKE_LOCK)
                val preparedListener = MediaPlayer.OnPreparedListener { m ->
                    val length = runCatching { m.duration.toLong() }.getOrDefault(-1L)
                    fun prepared(atMs: Long) = onCurrent(m) {
                        main.removeCallbacks(timeout)
                        clock = times
                        verseStart = start
                        duration = if (verse == times.count && length > start) length - start else times.span(verse)
                        position = atMs - start
                        p.offset = 0L
                        ready = true
                        if (!p.paused) startMedia() else publish()
                    }
                    // Verified leading silence only, with 150 ms retained before speech.
                    // Keep the clock absolute: never subtract the intro from later timestamps.
                    val lead = if (key != "1:1") 0L else when (source) {
                        "m112" -> 1960L
                        "m119" -> 1220L
                        "m332", "m102" -> 1050L
                        "m118", "m76", "m81", "m152" -> 570L
                        "m51" -> 360L
                        else -> 0L
                    }
                    val seek = start + (if (offset < times.span(verse)) offset else 0L).coerceAtLeast(lead)
                    if (seek > 0) {
                        m.setOnSeekCompleteListener {
                            it.setOnSeekCompleteListener(null)
                            prepared(seek)
                        }
                        try { m.seekTo(seek, MediaPlayer.SEEK_CLOSEST) }
                        catch (_: Exception) { onCurrent(m) { finish("failed") } }
                    } else prepared(0L)
                }
                media.setOnCompletionListener { m -> onCurrent(m) { complete() } }
                media.setOnErrorListener { m,_,_ -> onCurrent(m) { finish("failed") }; true }
                media.setOnPreparedListener(preparedListener)
                if (next == null) {
                    media.setDataSource(path)
                    if (token === owner) media.prepareAsync()
                } else if (next.ready && token === owner) preparedListener.onPrepared(media)
            } catch (_: Exception) { main.post { if (token === owner) finish("failed") } }
        }
    }

    private fun startMedia() {
        val p = current ?: return
        if (spacing.pending || p.paused) return
        val rate = p.speed
        withPlayer { m ->
            // playbackParams alone can start the codec without reporting a
            // started PlayerBase to Android. Media keys then have no owner.
            if (!m.isPlaying) m.start()
            // The original source plays at its native rate unless explicitly adjusted.
            if (appliedSpeed != rate) {
                m.playbackParams = PlaybackParams().allowDefaults().setPitch(1f).setSpeed(rate)
                appliedSpeed = rate
            }
            val at = m.currentPosition.toLong()
            onCurrent(m) {
                releaseWake()
                position = (at - verseStart).coerceAtLeast(0)
                positionAt = SystemClock.elapsedRealtime()
                if (!p.paused) { publish(); scheduleBoundary(position) }
            }
        }
    }

    // Check the decoder position only near the next verse. Buffering never credits an unheard verse.
    private fun scheduleBoundary(elapsed: Long) {
        main.removeCallbacks(boundary)
        val p = current ?: return
        val times = clock ?: return
        if (p.paused || !ready) return
        if (p.queue.key.substringAfter(':').toInt() == times.count) {
            primeNext(p)
            return
        }
        main.postDelayed(boundary, ((duration - elapsed) / p.speed).toLong().coerceAtLeast(16L))
    }
    private val boundary = Runnable {
        withPlayer { m ->
            val absolute = m.currentPosition.toLong()
            onCurrent(m) {
                if (current?.paused == false && ready) {
                    val elapsed = absolute - verseStart
                    if (elapsed >= duration) complete(absolute) else scheduleBoundary(elapsed)
                }
            }
        }
    }
    private fun complete(absolute: Long? = null) {
        val p = current ?: return
        val key = p.queue.key
        val oldVoice = p.source
        p.reply("credited",key)
        if (!p.queue.advance(p.delay)) { finish("ended"); return }
        p.selectVoice()
        val times = clock
        val verse = key.substringAfter(':').toInt() + 1
        if (absolute != null && times != null && !p.paused && p.queue.gapMs == 0L &&
            oldVoice == p.source && p.queue.key == key.substringBefore(':') + ":" + verse) {
            verseStart = times.startMs(verse).toLong()
            duration = times.span(verse)
            position = (absolute - verseStart).coerceAtLeast(0)
            positionAt = SystemClock.elapsedRealtime()
            remember(p, position)
            publish()
            scheduleBoundary(position)
            return
        }
        // Prepare concurrently so the network wait isn't added to the interval.
        prepare(waitMs = p.queue.gapMs, adjacent = absolute == null && p.queue.gapMs == 0L)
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
            ready && !spacing.pending -> "playing"
            else -> "loading"
        }
        if (kind != p.kind || p.previousIndex != p.queue.index) {
            p.kind = kind
            if (p.segmented && p.previousIndex != p.queue.index) {
                bridge?.get()?.settings(JSONObject().put("id",p.id).put("index",p.queue.index).put("source",p.source))
            }
            p.previousIndex = p.queue.index
            p.reply(kind,p.queue.key)
        }
        val state = when (kind) {
            "paused" -> PlaybackState.STATE_PAUSED
            "playing" -> PlaybackState.STATE_PLAYING
            else -> PlaybackState.STATE_BUFFERING
        }
        val navigation = PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_SKIP_TO_PREVIOUS
        val title = if (saving != null) "جارٍ تنزيل سورة " + p.queue.key.substringBefore(':') else p.title()
        val byline = p.label
        val built = PlaybackState.Builder()
            .setActions(PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or
                PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_STOP or
                navigation or
                (if (ready && !spacing.pending && duration > 0) PlaybackState.ACTION_SEEK_TO else 0L))
            .setState(state,position,if (state == PlaybackState.STATE_PLAYING) p.speed else 0f,
                if (state == PlaybackState.STATE_PLAYING) positionAt else SystemClock.elapsedRealtime())
        built.addCustomAction("stop","إيقاف نهائي",R.drawable.recitation_stop)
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
        add(android.R.drawable.ic_media_previous,"السابق","previous")
        if (p.paused) add(android.R.drawable.ic_media_play,"متابعة","resume")
        else add(android.R.drawable.ic_media_pause,"إيقاف مؤقت","pause")
        add(android.R.drawable.ic_media_next,"التالي","next")
        add(R.drawable.recitation_stop,"إيقاف نهائي","stop")
        if (!promoted) {
            startForeground(NOTE,notification.build())
            promoted = true
        } else getSystemService(NotificationManager::class.java).notify(NOTE,notification.build())
    }

    private fun finish(kind:String, value:String = "") {
        val p = current ?: return
        p.uid?.let { uid ->
            if (kind == "ended") positions(this).edit().remove(uid).apply()
            else {
                // Store a synchronous fallback for immediate reopen. The audio
                // looper then corrects for buffering before clearMedia releases it.
                remember(p, estimatedPosition(p))
                if (kind == "stopped" && ready && !p.paused && !spacing.pending) {
                    val saved = playlistPosition(this, uid)
                    val startMs = verseStart
                    val owner = token
                    audio.post {
                        val m = player
                        if (m != null && owner === playerToken) {
                            val actual = runCatching { m.currentPosition.toLong() }.getOrNull()
                            if (actual != null && actual >= 0L) main.post {
                                if (pending?.uid != uid && service?.current?.uid != uid &&
                                    playlistPosition(this, uid) == saved) remember(p, actual - startMs)
                            }
                        }
                    }
                }
            }
        }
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
        downloads.cancel()
        unregisterReceiver(disconnect)
        session.release()
        worker.quitSafely()
        super.onDestroy()
    }
}
