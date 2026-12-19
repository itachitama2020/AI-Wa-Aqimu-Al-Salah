package org.aqimu.tilawa

import java.io.File
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.security.MessageDigest
import java.util.LinkedHashMap
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** Private, persistent cache for individual verses or complete chapters. All methods doing I/O run off the UI thread.
 * Only the user's offline job calls ensure. Playback never starts a bulk download.
 */
internal class RecitationFiles(
    private val root: File,
    private val manifest: (String) -> InputStream,
    private val open: (URL) -> HttpURLConnection = { it.openConnection() as HttpURLConnection }
) {
    companion object {
        // Sizes of the four pinned replacement tracks, also cached by beta 0.0.4.
        val openingSizes = mapOf("m76" to 1518062L, "m81" to 1208355L, "m102" to 1047184L, "m152" to 1225282L)
        val ids = voiceIndex.keys
        val jobs = voiceIndex.entries.associate { (id,v) -> v.job to id }
        fun chapter(source: String) = voiceIndex.getValue(source).chapter
        private const val MAX_CHAPTER = 512L * 1024 * 1024
        private val keyFormat = Regex("[1-9][0-9]{0,2}:[1-9][0-9]{0,2}")
        private val md5Format = Regex("[a-f0-9]{32}")
        private const val MIN = 256L
        private const val MAX = 16L * 1024 * 1024
    }

    private class Entry(val bytes: Long, val digest: String, val url: String? = null)
    // Keep at most two lazily opened manifests, even when sampling many readers.
    private val catalog = LinkedHashMap<String, Map<String, Entry>>(4, .75f, true)
    private val locks = Array(32) { Mutex() }

    private fun lookup(source: String, key: String): Pair<String, Entry> {
        val voice = voiceIndex.getValue(source)
        require(keyFormat.matches(key))
        val chapter = key.substringBefore(':').toInt()
        require(chapter in 1..114 && (!voice.chapter || key.substringAfter(':') == "1"))
        val number = chapter.toString().padStart(3,'0')
        if (voice.chapter && voice.folder.isNotEmpty()) {
            if (chapter == 1 && source in openingSizes) {
                val base = "https://raw.githubusercontent.com/itachitama2020/Mashayikh-Warattil-Quran-AI/13d95785e5e3a8fc1aff7fd1d693f0b6f896ad31"
                return number to Entry(0, "opening-v1", "$base/${voice.folder}/opening.mp3")
            }
            return number to Entry(0, "stream", "https://cdn.mp3quran.net/audio/${voice.folder}/$number.mp3")
        }
        val name = if (voice.chapter) number else number + key.substringAfter(':').padStart(3,'0')
        val index = synchronized(catalog) {
            catalog[source] ?: run {
                val rows = HashMap<String, Entry>(if (voice.chapter) 160 else 8320)
                manifest(source).bufferedReader().useLines { lines ->
                    for (line in lines) {
                        val parts = line.split('\t')
                        val size = parts[1].toLong()
                        val url = if (voice.chapter) parts[3] else null
                        if (voice.chapter) {
                            check(parts[0].length == 3 && url!!.startsWith("https://"))
                            check((size == 0L && parts[2] == "stream") ||
                                (size in MIN..MAX_CHAPTER && md5Format.matches(parts[2])))
                        } else check(parts[0].length == 6 && size in MIN..MAX && md5Format.matches(parts[2]))
                        check(rows.put(parts[0], Entry(size, parts[2], url)) == null)
                    }
                }
                if (catalog.size >= 2) catalog.remove(catalog.keys.first())
                catalog[source] = rows
                rows
            }
        }
        return name to index.getValue(name)
    }

    private fun url(source: String, name: String, entry: Entry) =
        URI(entry.url ?: "https://everyayah.com/data/${voiceIndex.getValue(source).folder}/$name.mp3").toURL()
    private fun target(source: String, name: String, entry: Entry): File {
        val file = File(root, "$source/${name.take(3)}/$name-${entry.digest}.mp3")
        if (entry.digest == "opening-v1" && !file.exists()) {
            val previous = File(file.parentFile, "001-stream.mp3")
            if (previous.length() == openingSizes[source] && complete(previous, entry)) return previous
        }
        return file
    }
    private fun lock(file: File) = locks[file.hashCode() and (locks.size - 1)]
    private fun complete(file: File, entry: Entry): Boolean =
        if (entry.bytes != 0L) file.length() == entry.bytes
        else file.length() in MIN..MAX_CHAPTER && runCatching {
            File(file.path + ".size").readText().toLong() == file.length()
        }.getOrDefault(false)

    fun stored(source: String, key: String): Boolean {
        val (name, entry) = lookup(source, key)
        return complete(target(source, name, entry), entry)
    }

    // Compare against the provider's published checksum from our signed manifest.
    // This detects transfer corruption, while HTTPS authenticates the source.
    private fun valid(file: File, entry: Entry): Boolean {
        if (!complete(file, entry)) return false
        // Large chapter transfers were checked before atomic publication.
        if (entry.url != null) return true
        val md = MessageDigest.getInstance("MD5")
        file.inputStream().use { input ->
            val buf = ByteArray(32768)
            while (true) {
                val n = input.read(buf)
                if (n < 0) break
                md.update(buf, 0, n)
            }
        }
        return matches(md, entry.digest)
    }

    private fun matches(md: MessageDigest, hex: String): Boolean {
        val bytes = md.digest()
        return bytes.indices.all { i ->
            val value = bytes[i].toInt() and 255
            value == hex[i*2].digitToInt(16) * 16 + hex[i*2+1].digitToInt(16)
        }
    }

    fun playback(source: String, key: String): String {
        val (name, entry) = lookup(source, key)
        val file = target(source, name, entry)
        if (file.exists()) {
            try {
                if (valid(file, entry)) return file.absolutePath
                // Do not remove a replacement published while checking the old file.
                val guard = lock(file)
                if (guard.tryLock()) {
                    try { if (!valid(file, entry)) file.delete() }
                    finally { guard.unlock() }
                }
            } catch (_: IOException) { /* Local read failed. Use the online original. */ }
        }
        return url(source, name, entry).toString()
    }

    suspend fun ensure(source: String, key: String): File {
        val (name, entry) = lookup(source, key)
        val file = target(source, name, entry)
        return lock(file).withLock {
            currentCoroutineContext().ensureActive()
            if (valid(file, entry)) return@withLock file
            val dir = file.parentFile!!
            if (!dir.isDirectory && !dir.mkdirs() && !dir.isDirectory) throw IOException("Audio directory")
            if (dir.usableSpace < entry.bytes + 32L * 1024 * 1024) throw IOException("ENOSPC")
            val part = File(dir, file.name + ".part")
            try {
                try {
                    fetch(url(source, name, entry), entry, part)
                } catch (failure: IOException) {
                    currentCoroutineContext().ensureActive()
                    if (failure is PermanentFailure || failure.message?.contains("ENOSPC")==true) throw failure
                    delay(1000)
                    fetch(url(source, name, entry), entry, part)
                }
                currentCoroutineContext().ensureActive()
                if (entry.bytes == 0L) File(file.path + ".size").writeText(part.length().toString())
                Files.move(part.toPath(), file.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
                file
            } finally { part.delete() }
        }
    }

    private class PermanentFailure(message: String) : IOException(message)

    private suspend fun fetch(url: URL, entry: Entry, part: File) {
        val job = currentCoroutineContext()
        job.ensureActive()
        val conn = open(url)
        try {
            conn.connectTimeout = 12000
            conn.readTimeout = 20000
            conn.useCaches = false
            conn.setRequestProperty("Accept-Encoding", "identity")
            val code = conn.responseCode
            if (code in 400..499 && code != 408) throw PermanentFailure("HTTP $code")
            if (code != 200) throw IOException("HTTP $code")
            val length = conn.contentLengthLong
            val expected = if (entry.bytes > 0) entry.bytes else length
            if (conn.contentType.orEmpty().startsWith("text/", true) || expected !in MIN..MAX_CHAPTER ||
                (length >= 0 && length != expected))
                throw PermanentFailure("Invalid audio response")
            if (part.parentFile!!.usableSpace < expected + 32L * 1024 * 1024) throw IOException("ENOSPC")
            val md = if (entry.bytes > 0) MessageDigest.getInstance("MD5") else null
            val buf = ByteArray(32768)
            var count = 0L
            conn.inputStream.buffered().use { input ->
                if (md == null) {
                    // Some original chapter MP3s contain a zero-padded first frame.
                    input.mark(4100)
                    var a = input.read()
                    var padding = 0
                    while (a == 0 && padding++ < 4096) a = input.read()
                    val b = input.read()
                    val c = input.read()
                    if (!(a == 73 && b == 68 && c == 51 || a == 255 && b and 224 == 224))
                        throw PermanentFailure("Expected MPEG audio")
                    input.reset()
                }
                part.outputStream().use { out ->
                    while (true) {
                        job.ensureActive()
                        val n = input.read(buf)
                        if (n < 0) break
                        count += n
                        if (count > expected) throw PermanentFailure("Audio too long")
                        md?.update(buf,0,n)
                        out.write(buf,0,n)
                    }
                }
            }
            if (count != expected) throw IOException("Incomplete audio")
            if (md != null && !matches(md, entry.digest)) throw PermanentFailure("Wrong audio checksum")
        } finally { conn.disconnect() }
    }
}
