package org.aqimu.tilawa

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.media.*
import android.net.Uri
import android.os.SystemClock
import androidx.core.content.FileProvider
import dev.tilawa.TilawaSession
import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteOrder
import java.util.UUID
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import org.json.JSONArray
import org.json.JSONObject

private const val RATE = 16000
private const val PICK_REFERENCE = 914
// A cancelled vendor start/stop can outlive its Activity. Never open a second
// recorder until release() has actually returned on the audio worker.
private val microphoneOwned = java.util.concurrent.atomic.AtomicBoolean(false)
private val VERSE = Regex("[1-9][0-9]{0,2}:[1-9][0-9]{0,2}")

/** One microphone, two bounded consumers. Only finished AAC files are listed or shared. */
internal class Recordings(
    private val activity: Activity,
    private val ui: CoroutineScope,
    private val message: (String) -> Unit
) {
    private val dir = File(activity.filesDir, "recordings")
    private val ranges = activity.getSharedPreferences("recording-ranges", 0)
    private val archive = RecordingArchive(dir) { retained ->
        val obsolete = ranges.all.keys - retained
        if (obsolete.isNotEmpty()) {
            val edit = ranges.edit()
            obsolete.forEach { edit.remove(it) }
            edit.apply()
        }
    }
    private val references = activity.getSharedPreferences("reference-audio", 0)
    @Volatile var currentId = ""
        private set
    @Volatile var elapsed = 0
        private set
    @Volatile private var finishedFile: File? = null

    // Called once after the recording and recognizer have finished. Never
    // attach a late event to a different session or create orphan metadata.
    fun saveRange(id: String, first: String, last: String) {
        if (id.isEmpty() || id != currentId || !VERSE.matches(first) || !VERSE.matches(last)) return
        // The writer already identified and pruned the successful recording.
        // Do not enumerate and sort the archive again for every range update.
        val file = finishedFile ?: return
        if (!file.name.startsWith(id + "_") || !file.isFile) return
        ranges.edit().putString(id, "$first|$last").apply()
    }

    fun list(): String = JSONArray().apply {
        for (file in archive.files()) {
            val id = file.name.substringBefore('_')
            val position = ranges.getString(id, null)
            put(JSONObject()
                .put("id", id)
                .put("first", position?.substringBefore('|'))
                .put("last", position?.substringAfter('|'))
                .put("date", file.name.substringBefore('-').toLong())
                .put("duration", file.nameWithoutExtension.substringAfter('_').toLong()))
        }
    }.toString()

    @SuppressLint("MissingPermission") // MainActivity verifies permission before calling.
    suspend fun listen(session: Deferred<TilawaSession>, clock: RecognitionClock, cold: Boolean, silenceSeconds: Int, persist: Boolean, onStarted: suspend () -> Unit,
                       onSilence: (String) -> Unit, onFailure: () -> Unit): Capture {
        stopPlayback()
        check(microphoneOwned.compareAndSet(false,true)) { "Microphone still releasing" }
        var opening: AudioRecord? = null
        try {
            // Audio server startup can block. Keep the reference until the main
            // dispatcher accepts handoff, including cancellation in transit.
            withContext(Dispatchers.IO) {
                val min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
                val mic = AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, RATE, AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT, maxOf(min, RATE * 2))
                opening = mic
                ensureActive()
                mic.startRecording()
                ensureActive()
                check(mic.recordingState == AudioRecord.RECORDSTATE_RECORDING)
                // Neither consumer receives audio from the start cue.
                onStarted()
                val discard = ShortArray(1024)
                var remaining = mic.bufferSizeInFrames
                while (remaining > 0) {
                    val n = mic.read(discard, 0, minOf(remaining, discard.size), AudioRecord.READ_NON_BLOCKING)
                    check(n >= 0)
                    if (n == 0) break
                    remaining -= n
                }
            }
            currentCoroutineContext().ensureActive()
        } catch (error: Exception) {
            withContext(NonCancellable + Dispatchers.IO) {
                try { opening?.release() } finally { microphoneOwned.set(false) }
            }
            throw error
        }
        elapsed = 0
        finishedFile = null
        currentId = System.currentTimeMillis().toString() + "-" + UUID.randomUUID().toString().replace("-", "")
        return Capture(checkNotNull(opening), session, clock, currentId, cold, silenceSeconds, persist, onSilence, onFailure)
    }

    inner class Capture(
        private val mic: AudioRecord,
        private val pending: Deferred<TilawaSession>,
        private val clock: RecognitionClock,
        id: String,
        cold: Boolean,
        silenceSeconds: Int,
        persist: Boolean,
        onSilence: (String) -> Unit,
        private val onFailure: () -> Unit
    ) {
        private val audio = Channel<ShortArray>(RecognitionClock.QUEUE_PACKETS)
        // Cold model loading can outlast the normal 10 s inference backlog.
        // At most 30 s (~960 KB PCM), allocated only as packets arrive.
        private val recognition = Channel<ShortArray>(RecognitionClock.QUEUE_PACKETS * if (cold) 3 else 1)
        @Volatile private var running = true
        @Volatile private var saving = persist
        @Volatile private var discarded = false

        private fun interrupt(reason: String = "انقطع التسميع. تحقق من الميكروفون وأعد المحاولة.") {
            ui.launch {
                if (running) {
                    running = false
                    onFailure()
                    message(reason)
                }
            }
        }

        private val engine = ui.launch(Dispatchers.IO) {
            try {
                // Capture may lead a cold local recognizer. Keep the bounded
                // queue ordered; the AAC writer never waits for inference.
                val session = pending.await()
                var samples = 0L
                for (pcm in recognition) {
                    if (session.isEnded) {
                        interrupt("انتهت جلسة التعرّف. يمكنك استئناف التسميع.")
                        break
                    }
                    samples += pcm.size
                    elapsed = (samples * 1000 / RATE).toInt()
                    clock.feed(pcm) { block ->
                        session.pushAudio(FloatArray(block.size) { block[it] / 32768f }, RATE)
                    }
                }
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                interrupt("توقّف التعرّف الصوتي. حاول استئناف التسميع.")
            }
        }

        private val writer = if (!persist) null else ui.launch(Dispatchers.IO) {
            val tmp = File(dir, "$id.part")
            try {
                dir.mkdirs()
                dir.listFiles()?.filter { it.name.endsWith(".part") &&
                    it.lastModified() < System.currentTimeMillis() - 86400000L }?.forEach { it.delete() }
                val duration = AacFile(tmp).use { it.encode(audio) }
                if (duration > 0) {
                    RandomAccessFile(tmp, "rw").use { it.fd.sync() }
                    val complete = File(dir, "${id}_$duration.m4a")
                    check(tmp.length() > 0)
                    val extractor = MediaExtractor()
                    try {
                        extractor.setDataSource(tmp.absolutePath)
                        check(extractor.trackCount == 1)
                        extractor.selectTrack(0)
                        check(extractor.sampleTime >= 0)
                    } finally {
                        extractor.release()
                    }
                    archive.finish(tmp, complete)
                    if (currentId == id) finishedFile = complete
                }
            } catch (error: Exception) {
                if (error is CancellationException) throw error
                saving = false
                ui.launch { message("تعذّر حفظ التسجيل. تحقق من المساحة المتاحة.") }
            } finally {
                tmp.delete()
            }
        }

        private val reader = ui.launch(Dispatchers.IO) {
            try {
                val silence = SilenceDetector.create(RATE, silenceSeconds)
                var packet = clock.firstPacketSamples
                while (running && isActive) {
                    val block = ShortArray(packet)
                    packet = RecognitionClock.PACKET_SAMPLES
                    var count = 0
                    // Never wait for an indefinitely blocked microphone during a lifecycle stop.
                    val timeout = SystemClock.elapsedRealtime() + 3000
                    while (count < block.size && running) {
                        val n = mic.read(block, count, block.size - count, AudioRecord.READ_NON_BLOCKING)
                        check(n >= 0 && SystemClock.elapsedRealtime() < timeout)
                        if (n == 0) delay(15) else count += n
                    }
                    if (count <= 0) {
                        interrupt()
                        break
                    }
                    val data = if (count == block.size) block else block.copyOf(count)
                    if (saving && !audio.trySend(data).isSuccess) {
                        saving = false
                        audio.close(IllegalStateException("storage stalled"))
                    }
                    if (!recognition.trySend(data).isSuccess) {
                        interrupt("تأخّر التعرّف عن التلاوة. يُحفظ التسجيل ويمكنك استئناف التسميع.")
                        break
                    }
                    if (running && silence?.accept(data) == true) {
                        ui.launch { if (running) onSilence(id) }
                    }
                }
            } catch (_: Exception) {
                interrupt()
            } finally {
                recognition.close()
                audio.close()
                runCatching { mic.stop() }
                try { mic.release() } finally { microphoneOwned.set(false) }
            }
        }

        // Called on the main thread if startup is cancelled or the test is abandoned.
        // Keep the separate AAC queue intact, including its last partial block.
        fun discardRecognition() {
            discarded = true
            running = false
            recognition.cancel()
            engine.cancel()
        }

        suspend fun stop(keep: Boolean, onStopped: suspend () -> Unit) {
            running = false
            if (withTimeoutOrNull(3_500L) { reader.join() } == null) {
                // A blocked vendor AudioRecord.stop must not own the controls.
                // No further reads are accepted. Keep final AAC frames intact.
                reader.cancel()
                recognition.cancel()
                engine.cancel()
                audio.close()
                withTimeoutOrNull(2_000L) { writer?.join() }
                error("microphone release timeout")
            }
            // AudioRecord has stopped and released. Emit once before the SDK drain.
            onStopped()
            // Both consumers drain in parallel. Bound the entire drain, including
            // the SDK's final end request, rather than just the pushAudio queue.
            // SDK calls can remain inside a native dispatcher even after their
            // coroutine is cancelled. Bound the wait independently of cleanup.
            val ending = ui.async(Dispatchers.IO) {
                engine.join()
                if (!keep && !discarded) pending.await().let { if (!it.isEnded) it.end() }
            }
            try {
                if (withTimeoutOrNull(4_000L) { ending.await(); true } == null) {
                    engine.cancel()
                    error("audio drain timeout")
                }
            } finally {
                ending.cancel()
                // Do not discard an AAC recording when recognition stalls.
                withTimeoutOrNull(2_000L) { writer?.join() }
            }
        }
    }

    private var player: MediaPlayer? = null
    private var clipStop: Job? = null
    private var pendingOpen: Job? = null
    private var prepareTimer: Job? = null

    fun stopPlayback() {
        pendingOpen?.cancel()
        pendingOpen = null
        prepareTimer?.cancel()
        prepareTimer = null
        clipStop?.cancel()
        clipStop = null
        val old = player
        player = null
        old?.release()
    }

    fun segment(verse: String, from: Int, to: Int) {
        if (!VERSE.matches(verse) || from !in 0..86400 || to !in 0..86400 ||
            (to <= from && to + from > 0)) return
        if (!references.contains(verse)) return message("اختر ملف التلاوة أولًا.")
        references.edit().putInt("$verse.start",from*1000).putInt("$verse.end",to*1000).apply()
        action("reference",verse,0)
    }

    @Suppress("DEPRECATION")
    fun action(action: String, id: String, at: Int) {
        stopPlayback()
        try {
            when (action) {
                "stop" -> return
                "import" -> {
                    if (!VERSE.matches(id)) return
                    references.edit().putString("pending", id).apply()
                    activity.startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "audio/*"
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
                    }, PICK_REFERENCE)
                }
                "reference" -> {
                    if (!VERSE.matches(id)) return
                    val uri = references.getString(id, null) ?: return message("اختر أولًا ملف تلاوة لهذه الآية.")
                    val start = references.getInt("$id.start",0)
                    val end = references.getInt("$id.end",0)
                    openReference(Uri.parse(uri), start, end)
                }
                "play", "clip", "share" -> {
                    val file = archive.files().firstOrNull { it.name.substringBefore('_') == id }
                        ?: return message("التسجيل غير متوفر على هذا الجهاز.")
                    if (action == "share") {
                        val uri = FileProvider.getUriForFile(activity, activity.packageName + ".backup", file)
                        val send = Intent(Intent.ACTION_SEND).apply {
                            type = "audio/mp4"
                            putExtra(Intent.EXTRA_STREAM, uri)
                            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                        }
                        activity.startActivity(Intent.createChooser(send, "مشاركة التسجيل"))
                    } else {
                        play(at.takeIf { action == "clip" }) { setDataSource(file.absolutePath) }
                    }
                }
            }
        } catch (_: Exception) {
            stopPlayback()
            message("تعذّر فتح الملف الصوتي أو مشاركته.")
        }
    }

    fun result(request: Int, result: Int, data: Intent?) {
        if (request != PICK_REFERENCE) return
        val verse = references.getString("pending", null) ?: return
        references.edit().remove("pending").apply()
        if (result != Activity.RESULT_OK) return
        val uri = data?.data ?: return
        if (uri.scheme != "content" || uri.authority == activity.packageName + ".backup") return
        try {
            val resolver = activity.contentResolver
            val previous = references.getString(verse, null)
            resolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
            references.edit().putString(verse, uri.toString()).remove("$verse.start").remove("$verse.end").apply()
            if (previous != null && previous !in references.all.values) {
                runCatching { resolver.releasePersistableUriPermission(Uri.parse(previous), Intent.FLAG_GRANT_READ_URI_PERMISSION) }
            }
            message("رُبط الملف المختار بالآية $verse للمقارنة.")
        } catch (_: Exception) {
            message("تعذّر الاحتفاظ بإذن قراءة الملف. اختر ملفًا محليًا.")
        }
    }

    // A document provider may fetch audio from the cloud. Never query it on the UI
    // thread. Keep ownership of the descriptor here even if the screen is closed.
    private fun openReference(uri: Uri, start: Int, end: Int) {
        val resolver = activity.applicationContext.contentResolver
        prepareTimer = ui.launch {
            delay(35000)
            stopPlayback()
            message("تأخر فتح التلاوة. تحقق من اتصالك أو جرّب ملفًا محليًا.")
        }
        pendingOpen = ui.launch {
            try {
                withContext(Dispatchers.IO) {
                    checkNotNull(resolver.openAssetFileDescriptor(uri, "r")).use { asset ->
                        withContext(Dispatchers.Main.immediate) {
                            ensureActive()
                            prepareTimer?.cancel()
                            play(null, start, end) {
                                if (asset.declaredLength < 0) setDataSource(asset.fileDescriptor)
                                else setDataSource(asset.fileDescriptor, asset.startOffset, asset.declaredLength)
                            }
                        }
                    }
                }
            } catch (failure: Exception) {
                ensureActive()
                stopPlayback()
                message("تعذّر فتح التلاوة. تحقق من الملف أو اختره مجددًا.")
            }
        }
    }

    private fun play(at: Int?, from: Int = 0, to: Int = 0, source: MediaPlayer.() -> Unit) {
        val media = MediaPlayer()
        player = media
        fun failed(reason: String = "تعذّر تشغيل الصوت. تحقق من الملف.") {
            if (media !== player) return
            stopPlayback()
            message(reason)
        }
        fun start() {
            prepareTimer?.cancel()
            prepareTimer = null
            media.start()
        }
        media.setOnCompletionListener { if (it === player) stopPlayback() }
        media.setOnErrorListener { _, _, _ -> failed(); true }
        media.setOnPreparedListener { p ->
            if (p !== player) return@setOnPreparedListener
            try {
                if (at == null && to == 0) start()
                else {
                    val duration = p.duration.toLong()
                    if (duration <= 0 || from >= duration || to > duration + 500 ||
                        (at != null && (at < 0 || at > duration + 500))) {
                        failed("توقيت المقطع غير متاح.")
                        return@setOnPreparedListener
                    }
                    p.setOnSeekCompleteListener { ready ->
                        if (ready !== player) return@setOnSeekCompleteListener
                        try {
                            val finish = if (at != null) at + 2000L else to.toLong()
                            val remaining = (finish - ready.currentPosition).coerceAtLeast(100)
                            start()
                            clipStop = ui.launch {
                                delay(remaining)
                                if (ready === player) stopPlayback()
                            }
                        } catch (_: IllegalStateException) { failed() }
                    }
                    p.seekTo(if (at == null) from.toLong() else (at - 4000L).coerceAtLeast(0), MediaPlayer.SEEK_CLOSEST)
                }
            } catch (_: IllegalStateException) { failed() }
        }
        media.source()
        prepareTimer = ui.launch {
            delay(35000)
            failed("تعذّر تجهيز التسجيل. جرّب ملفًا آخر.")
        }
        media.prepareAsync()
    }
}

/** PCM timestamps are sample counts, independent of disk and model latency. */
private class AacFile(private val file: File) : java.io.Closeable {
    private val codec = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC)
    private var muxer: MediaMuxer? = null
    private var track = -1
    private var samples = 0L
    private val info = MediaCodec.BufferInfo()

    suspend fun encode(audio: Channel<ShortArray>): Long {
        val format = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, RATE, 1).apply {
            setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
            setInteger(MediaFormat.KEY_BIT_RATE, 48000)
        }
        codec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
        codec.start()
        muxer = MediaMuxer(file.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
        for (block in audio) {
            var offset = 0
            while (offset < block.size) {
                val index = input()
                val buffer = checkNotNull(codec.getInputBuffer(index)).order(ByteOrder.nativeOrder()).asShortBuffer()
                val count = minOf(buffer.remaining(), block.size - offset)
                check(count > 0)
                buffer.put(block, offset, count)
                codec.queueInputBuffer(index, 0, count * 2, samples * 1000000 / RATE, 0)
                offset += count
                samples += count
                drain(false)
            }
        }
        if (samples == 0L) return 0
        codec.queueInputBuffer(input(), 0, 0, samples * 1000000 / RATE, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
        drain(true)
        check(track >= 0)
        checkNotNull(muxer).stop()
        return samples * 1000 / RATE
    }

    private fun input(): Int {
        val deadline = SystemClock.elapsedRealtime() + 3000
        while (true) {
            val index = codec.dequeueInputBuffer(10000)
            if (index >= 0) return index
            drain(false)
            check(SystemClock.elapsedRealtime() < deadline)
        }
    }

    private fun drain(ending: Boolean) {
        val out = checkNotNull(muxer)
        val deadline = SystemClock.elapsedRealtime() + 3000
        while (true) {
            check(SystemClock.elapsedRealtime() < deadline)
            when (val index = codec.dequeueOutputBuffer(info, if (ending) 10000L else 0L)) {
                MediaCodec.INFO_TRY_AGAIN_LATER -> if (!ending) return
                MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
                    track = out.addTrack(codec.outputFormat)
                    out.start()
                }
                in 0..Int.MAX_VALUE -> {
                    if (info.size > 0 && (info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) == 0) {
                        out.writeSampleData(track, checkNotNull(codec.getOutputBuffer(index)), info)
                    }
                    codec.releaseOutputBuffer(index, false)
                    if ((info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) return
                }
            }
        }
    }

    override fun close() {
        try { codec.release() } finally { muxer?.release() }
    }
}
