package org.aqimu.tilawa

import android.app.Activity
import android.content.Context
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.graphics.*
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.os.Handler
import android.os.HandlerThread
import android.text.Layout
import android.text.StaticLayout
import android.text.TextDirectionHeuristics
import android.text.TextPaint
import android.util.AtomicFile
import androidx.core.content.FileProvider
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject
import java.io.File
import java.net.URL
import java.util.zip.GZIPInputStream
import javax.net.ssl.HttpsURLConnection

/** Shared by playback and the opt-in offline job. The process holds no Activity here. */
internal object RecitationCache {
    val ids = RecitationFiles.ids
    @Volatile private var cache: RecitationFiles? = null

    private fun files(c: Context): RecitationFiles = cache ?: synchronized(this) {
        val app = c.applicationContext
        cache ?: RecitationFiles(File(app.noBackupFilesDir, "recitations"),
            { source -> app.assets.open("reciters/$source.tsv") }).also { cache = it }
    }

    // The scheduler calls stored from its I/O worker.
    fun stored(c: Context, source: String, key: String) = files(c).stored(source, key)
    suspend fun ensure(c: Context, source: String, key: String): File =
        withContext(Dispatchers.IO) { files(c).ensure(source, key) }
    fun playback(c: Context, source: String, key: String) = files(c).playback(source, key)
}

/** The WebView sends verse keys and commands, never arbitrary URLs or paths. */
internal class VerseTools(
    private val activity: Activity,
    private val ui: CoroutineScope,
    private val evaluate: (String) -> Unit
) {
    // Keep all calls on a single Looper. In particular release() can block on
    // network preparation and must never run inside the reader UI thread.
    private var audioThread: HandlerThread? = null
    private var audio: Handler? = null
    private var player: MediaPlayer? = null // audio thread only
    @Volatile private var playId: Int? = null
    private var timeout: Job? = null
    private var imageJob: Job? = null
    private val downloads = mutableSetOf<String>()
    private val books = mapOf("easy" to "tafsir-book-2012", "short" to "tafsir-book-2003", "words" to "meanings")
    private fun book(id: String) = File(activity.filesDir, "tafsir-${books.getValue(id)}.json")
    private fun reply(id: Int, kind: String, value: String = "") {
        evaluate("verseReply($id,'$kind',${JSONObject.quote(value)})")
    }

    fun handle(action: String, raw: String) {
        val data = runCatching { JSONObject(raw) }.getOrNull() ?: return
        val id = data.optInt("id", -1)
        if (id < 0) return
        val key = data.optString("key")
        val source = data.optString("source")
        val text = data.optString("text")
        try {
            when (action) {
                "list" -> reply(id,"list", books.keys.filter { book(it).isFile }.joinToString(","))
                "download" -> if (source in books && downloads.add(source)) ui.launch {
                    try {
                        withContext(Dispatchers.IO) {
                            downloadLock.withLock {
                                if (!book(source).isFile) download(source)
                            }
                        }
                        reply(id,"download",source)
                    } catch (e: CancellationException) {
                        throw e
                    } catch (_: Exception) {
                        reply(id,"failed","تعذّر تنزيل الكتاب. تحقّق من الاتصال والمساحة وأعد المحاولة.")
                    } finally { downloads.remove(source) }
                } else reply(id,"failed","جارٍ تنزيل هذا الكتاب. أعد فتحه بعد قليل.")
                "read" -> if (source in books && verse.matches(key)) ui.launch {
                    try {
                        val entry = withContext(Dispatchers.IO) {
                            lock.withLock {
                                if (lastBook?.first != source)
                                    lastBook = source to JSONObject(book(source).readText())
                                lastBook!!.second.optString(key, "")
                            }
                        }
                        reply(id,"read",entry)
                    } catch (e: CancellationException) {
                        throw e
                    } catch (_: Exception) {
                        reply(id,"failed","تعذّر فتح الكتاب.")
                    }
                }
                "play" -> if (verse.matches(key) && source in RecitationCache.ids) play(id,key,source)
                    else reply(id,"failed","القارئ أو الآية غير متاح.")
                "busy" -> reply(id,"failed","أوقف التسميع وانتظر اكتمال حفظ التسجيل.")
                "inactive" -> reply(id,"stopped")
                "stop" -> stop()
                "cancelImage" -> cancelImage()
                "copy" -> if (text.isNotBlank()) {
                    activity.getSystemService(ClipboardManager::class.java)
                        .setPrimaryClip(ClipData.newPlainText("آيات", text))
                    reply(id,"copied")
                }
                "share" -> if (text.isNotBlank()) send(Intent(Intent.ACTION_SEND)
                    .setType("text/plain").putExtra(Intent.EXTRA_TEXT, text))
                "image" -> if (text.isNotBlank()) imageJob = ui.launch {
                    try {
                        val png = withContext(Dispatchers.Default) { image(text) }
                        val uri = FileProvider.getUriForFile(activity,activity.packageName+".backup",png)
                        if (!activity.hasWindowFocus()) {
                            reply(id,"failed","عُد إلى المصحف وأعد المحاولة.")
                            return@launch
                        }
                        send(Intent(Intent.ACTION_SEND).setType("image/png")
                            .putExtra(Intent.EXTRA_STREAM,uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
                        reply(id,"shared")
                    } catch (e: CancellationException) { throw e }
                    catch (_: Exception) { reply(id,"failed","تعذّر إعداد الصورة. جرّب تحديد آيات أقل.") }
                }
            }
        } catch (_: Exception) {
            if (action == "play") {
                playId = null
                stop()
            }
            reply(id,"failed","تعذّر إتمام الطلب.")
        }
    }

    private fun send(intent: Intent) {
        activity.startActivity(Intent.createChooser(intent,"مشاركة الآيات"))
    }

    private fun image(text: String): File {
        val paint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.rgb(24,55,49)
            textSize = 54f
            textLocale = java.util.Locale.forLanguageTag("ar")
        }
        fun layout() = StaticLayout.Builder.obtain(text,0,text.length,paint,940)
            .setAlignment(Layout.Alignment.ALIGN_CENTER).setTextDirection(TextDirectionHeuristics.RTL)
            .setLineSpacing(14f,1.16f).setIncludePad(true).build()
        var lines = layout()
        while (lines.height > 5200 && paint.textSize > 30f) {
            paint.textSize -= 3f
            lines = layout()
        }
        require(lines.height <= 5200)
        val bitmap = Bitmap.createBitmap(1080, lines.height+168, Bitmap.Config.ARGB_8888)
        try {
            val canvas = Canvas(bitmap)
            canvas.drawColor(Color.rgb(255,251,237))
            val border = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.STROKE
                strokeWidth = 3f
                color = Color.rgb(178,137,57)
            }
            canvas.drawRoundRect(28f,28f,1052f,bitmap.height-28f,30f,30f,border)
            canvas.translate(70f,84f)
            lines.draw(canvas)
            val dir = File(activity.cacheDir,"verse-cards").apply { mkdirs() }
            dir.listFiles()?.filter { System.currentTimeMillis()-it.lastModified() > 86400000 }?.forEach { it.delete() }
            val file = File.createTempFile("ayah-", ".png", dir)
            file.outputStream().use { check(bitmap.compress(Bitmap.CompressFormat.PNG,100,it)) }
            return file
        } finally { bitmap.recycle() }
    }

    fun cancelImage() {
        imageJob?.cancel()
        imageJob = null
    }

    fun stop() {
        timeout?.cancel()
        timeout = null
        val old = playId ?: return
        releasePlayer()
        reply(old,"stopped")
    }

    private fun releasePlayer() {
        playId = null
        audio?.post {
            val previous = player
            player = null
            runCatching { previous?.release() }
        }
    }

    fun close() {
        stop()
        audioThread?.quitSafely()
        audioThread = null
        audio = null
    }

    private fun play(id: Int, key: String, source: String) {
        stop()
        val queue = audio ?: Handler(HandlerThread("VerseAudio").also {
            it.start()
            audioThread = it
        }.looper).also { audio = it }
        playId = id
        fun finish(ok: Boolean) {
            ui.launch {
                if (playId != id) return@launch
                timeout?.cancel()
                timeout = null
                releasePlayer()
                if (ok) reply(id,"ended") else reply(id,"failed","تعذّر تشغيل التلاوة. تحقّق من الإنترنت أو غيّر القارئ.")
            }
        }
        timeout = ui.launch { delay(20_000L); finish(false) }
        queue.post {
            if (playId != id) return@post
            try {
                val media = MediaPlayer()
                player = media
                media.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                media.setOnCompletionListener { finish(true) }
                media.setOnErrorListener { _,_,_ -> finish(false); true }
                media.setOnPreparedListener {
                    if (playId != id || player !== it) return@setOnPreparedListener
                    try {
                        it.start()
                        ui.launch {
                            if (playId != id) return@launch
                            timeout?.cancel()
                            reply(id,"playing")
                        }
                    } catch (_: Exception) { finish(false) }
                }
                val location = RecitationCache.playback(activity,source,key)
                if (playId != id) return@post
                media.setDataSource(location)
                if (playId == id) media.prepareAsync()
            } catch (_: Exception) { finish(false) }
        }
    }

    private var lastBook: Pair<String,JSONObject>? = null
    private suspend fun download(id: String) {
        val url = URL("https://quranpedia.net/dumps/${books.getValue(id)}.json.gz")
        val connection = url.openConnection() as HttpsURLConnection
        connection.connectTimeout = 15000
        connection.readTimeout = 40000
        connection.setRequestProperty("Accept-Encoding","identity")
        val raw = try {
            connection.inputStream.buffered().use { stream ->
                stream.mark(2)
                val compressed = stream.read() == 31 && stream.read() == 139
                stream.reset()
                val decoded = if (compressed) GZIPInputStream(stream) else stream
                decoded.bufferedReader().use { input ->
                    val block = CharArray(16384)
                    buildString {
                        while (true) {
                            currentCoroutineContext().ensureActive()
                            val n = input.read(block)
                            if (n < 0) break
                            check(length+n <= 12_000_000)
                            append(block,0,n)
                        }
                    }
                }
            }
        } finally { connection.disconnect() }
        currentCoroutineContext().ensureActive()
        val index = indexBook(id,raw)
        currentCoroutineContext().ensureActive()
        val atomic = AtomicFile(book(id))
        val out = atomic.startWrite()
        try {
            out.write(index.toString().toByteArray())
            atomic.finishWrite(out)
        } catch (e: Exception) { atomic.failWrite(out); throw e }
        lock.withLock { lastBook = id to index }
    }

    companion object {
        private val downloadLock = Mutex()
        private val lock = Mutex()
        private val verse = Regex("[1-9][0-9]{0,2}:[1-9][0-9]{0,2}")
        private val lineBreak = Regex("<br\\s*/?>")
        private val htmlTag = Regex("<[^>]+>")
        internal fun indexBook(id: String, raw: String): JSONObject {
            val doc = JSONObject(raw)
            val words = id == "words"
            if (!words) require(doc.getJSONObject("book").getInt("id") == if (id == "easy") 2012 else 2003)
            val rows = doc.getJSONArray(if (words) "data" else "ayahs")
            val index = JSONObject()
            for (i in 0 until rows.length()) {
                val row = rows.getJSONObject(i)
                val key = "${row.getInt("surah")}:${row.getInt("ayah")}"
                require(verse.matches(key) && !index.has(key))
                val content = if (words) {
                    val sections = row.getJSONArray("meanings")
                    buildString {
                        for (n in 0 until sections.length()) {
                            val section = sections.getJSONObject(n)
                            val entries = section.getJSONArray("words")
                            if (entries.length()==0) continue
                            appendLine(section.getJSONObject("book_info").getString("name"))
                            for (j in 0 until entries.length()) {
                                val item = entries.getJSONObject(j)
                                appendLine(item.getString("text")+" — "+item.getString("meaning"))
                            }
                            appendLine()
                        }
                    }
                } else row.getJSONArray("content").getJSONObject(0).getString("text")
                val value = content.replace(lineBreak,"\n").replace(htmlTag,"").trim()
                require(value.length <= 32000 && (words || value.isNotEmpty()))
                index.put(key,value)
            }
            require(if (words) index.length() in 4000..6236 else index.length() == 6236)
            return index
        }
    }
}
