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
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** Private, persistent, per-verse cache. All methods doing I/O run off the UI thread.
 * Only the user's offline job calls ensure. Playback never starts a bulk download.
 */
internal class RecitationFiles(
    private val root: File,
    private val manifest: (String) -> InputStream,
    private val open: (URL) -> HttpURLConnection = { it.openConnection() as HttpURLConnection }
) {
    companion object {
        private val folders = mapOf(
            "afasy" to "Alafasy_64kbps",
            "husary" to "Husary_64kbps",
            "salama" to "Yaser_Salamah_128kbps"
        )
        val ids = folders.keys.toList()
        private val keyFormat = Regex("[1-9][0-9]{0,2}:[1-9][0-9]{0,2}")
        private val md5Format = Regex("[a-f0-9]{32}")
        private const val MIN = 256L
        private const val MAX = 16L * 1024 * 1024
    }

    private class Entry(val bytes: Long, val digest: String)
    private val catalog = ConcurrentHashMap<String, Map<String, Entry>>()
    private val locks = Array(32) { Mutex() }

    private fun lookup(source: String, key: String): Pair<String, Entry> {
        require(source in folders && keyFormat.matches(key))
        val name = key.substringBefore(':').padStart(3,'0') + key.substringAfter(':').padStart(3,'0')
        val index = catalog.computeIfAbsent(source) {
            val rows = HashMap<String, Entry>(8320)
            manifest(source).bufferedReader().useLines { lines ->
                for (line in lines) {
                    val parts = line.split('\t')
                    val size = parts[1].toLong()
                    check(parts[0].length == 6 && size in MIN..MAX && md5Format.matches(parts[2]))
                    check(rows.put(parts[0], Entry(size, parts[2])) == null)
                }
            }
            rows
        }
        return name to index.getValue(name)
    }

    private fun url(source: String, name: String) =
        URI("https://everyayah.com/data/${folders.getValue(source)}/$name.mp3").toURL()
    private fun target(source: String, name: String, entry: Entry) =
        File(root, "$source/${name.take(3)}/$name-${entry.digest}.mp3")
    private fun lock(file: File) = locks[file.hashCode() and (locks.size - 1)]
    private fun complete(file: File, entry: Entry): Boolean =
        file.length() == entry.bytes

    fun stored(source: String, key: String): Boolean {
        val (name, entry) = lookup(source, key)
        return complete(target(source, name, entry), entry)
    }

    // Compare against the provider's published checksum from our signed manifest.
    // This detects transfer corruption, while HTTPS authenticates the source.
    private fun valid(file: File, entry: Entry): Boolean {
        if (!complete(file, entry)) return false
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
        return url(source, name).toString()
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
                    fetch(url(source, name), entry, part)
                } catch (failure: IOException) {
                    currentCoroutineContext().ensureActive()
                    if (failure is PermanentFailure || failure.message?.contains("ENOSPC")==true) throw failure
                    delay(1000)
                    fetch(url(source, name), entry, part)
                }
                currentCoroutineContext().ensureActive()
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
            if (conn.contentType.orEmpty().startsWith("text/", true) ||
                (length >= 0 && length != entry.bytes))
                throw PermanentFailure("Invalid audio response")
            val md = MessageDigest.getInstance("MD5")
            val buf = ByteArray(32768)
            var count = 0L
            conn.inputStream.use { input ->
                part.outputStream().use { out ->
                    while (true) {
                        job.ensureActive()
                        val n = input.read(buf)
                        if (n < 0) break
                        count += n
                        if (count > entry.bytes) throw PermanentFailure("Audio too long")
                        md.update(buf,0,n)
                        out.write(buf,0,n)
                    }
                }
            }
            if (count != entry.bytes) throw IOException("Incomplete audio")
            if (!matches(md, entry.digest)) throw PermanentFailure("Wrong audio checksum")
        } finally { conn.disconnect() }
    }
}
