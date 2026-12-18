package org.aqimu.tilawa

import java.io.*
import java.net.HttpURLConnection
import java.net.URI
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.security.MessageDigest
import java.util.zip.Inflater
import kotlinx.coroutines.*

/** Only ranges and digests from the signed APK index are trusted. */
internal class PageStore(private val dir: File, index: InputStream) {
    data class Page(val path:String, val bytes:Int, val digest:String, val offset:Long, val packed:Int) {
        val end get() = offset + packed
    }
    val pages = index.bufferedReader().useLines { rows ->
        rows.map { line ->
            val a = line.split('\t')
            require(a.size == 10 && a[5] == "mushaf-v1.pack" && a[6].toLong() == SIZE)
            val name = "pages/${a[0]}/${a[1]}.svg"
            val entry = Page(name, a[3].toInt(), a[4], a[8].toLong(), a[9].toInt())
            require(entry.bytes in 1..4_000_000 && entry.packed in 1..1_000_000 &&
                entry.offset in 0L..(SIZE-entry.packed) && entry.digest.matches(HASH))
            entry
        }.toList()
    }
    val byPath = pages.associateBy { it.path }
    init {
        check(byPath.size == 1208 && pages.size == byPath.size)
        check(dir.isDirectory || dir.mkdirs() || dir.isDirectory)
    }
    private fun file(p:Page) = File(dir,p.digest + ".page")
    fun present(p:Page) = file(p).length() == p.packed.toLong()

    fun importInto(destination:PageStore,p:Page) {
        if (!present(p)) return
        // A foreground request can arrive during the upgrade. Share the same
        // path lock and never overwrite an already published record.
        synchronized(destination.pending) {
            if (destination.pending.containsKey(p.path) || destination.present(p)) return
            try { destination.seed(p,file(p).readBytes()) }
            catch (_: IOException) { /* Leave this page eligible for repair. */ }
        }
    }
    fun seed(p:Page, data:ByteArray) {
        if (present(p)) return
        require(data.size == p.packed)
        decode(p,data + 0.toByte())
        publish(p,data)
    }
    private fun decode(p:Page, compressed:ByteArray): ByteArray {
        val bytes = ByteArray(p.bytes)
        val inflater = Inflater(true)
        try {
            inflater.setInput(compressed)
            var n = 0
            while (!inflater.finished() && n < bytes.size) {
                val amount = inflater.inflate(bytes, n, bytes.size-n)
                if (amount == 0) throw IOException("Incomplete page")
                n += amount
            }
            if (n != p.bytes || !inflater.finished() || inflater.bytesRead != p.packed.toLong())
                throw IOException("Invalid page length")
        } catch (bad:java.util.zip.DataFormatException) {
            throw IOException("Invalid compressed page",bad)
        } finally { inflater.end() }
        val hash = MessageDigest.getInstance("SHA-256").digest(bytes)
        if (!hash.indices.all { i -> (hash[i].toInt() and 255) ==
            p.digest[i*2].digitToInt(16)*16 + p.digest[i*2+1].digitToInt(16) })
            throw IOException("Page digest mismatch")
        return bytes
    }
    fun read(p:Page): ByteArray? {
        if (!present(p)) return null
        return try {
            val data = ByteArray(p.packed+1)
            DataInputStream(file(p).inputStream()).use { it.readFully(data,0,p.packed) }
            decode(p,data)
        } catch (_:IOException) { null }
    }

    private val pending = mutableMapOf<String, CompletableDeferred<Unit>>()
    // Prefetch and a reader's explicit request share one transfer per page.
    suspend fun fetch(batch:List<Page>, repair:Boolean=false,
                      open:(Long,Long)->HttpURLConnection = ::range) {
        if (batch.isEmpty()) return
        val owned = mutableListOf<Page>()
        val done = CompletableDeferred<Unit>()
        val wait = synchronized(pending) {
            val first = batch.first()
            pending[first.path] ?: run {
                for (p in batch) {
                    if (pending.containsKey(p.path) || (present(p) && (!repair || read(p)!=null))) break
                    pending[p.path]=done
                    owned.add(p)
                }
                null
            }
        }
        if (wait != null) {
            wait.await()
            if (read(batch.first()) == null) fetch(batch.take(1),true,open)
            return
        }
        if (owned.isEmpty()) return
        try {
            val start = owned.first().offset
            val end = owned.last().end
            val conn = open(start,end-1)
            try {
                if (conn.responseCode != 206 || conn.getHeaderField("Content-Range") != "bytes $start-${end-1}/$SIZE" ||
                    (conn.contentLengthLong >= 0 && conn.contentLengthLong != end-start))
                    throw IOException("Unexpected page range")
                DataInputStream(conn.inputStream.buffered(32768)).use { input ->
                    var pos = start
                    for (p in owned) {
                        currentCoroutineContext().ensureActive()
                        val gap = p.offset-pos
                        check(gap in 0L..4096L)
                        input.readFully(ByteArray(gap.toInt()))
                        val bytes = ByteArray(p.packed+1)
                        input.readFully(bytes,0,p.packed)
                        decode(p,bytes)
                        currentCoroutineContext().ensureActive()
                        publish(p,bytes)
                        pos = p.end
                        synchronized(pending) { pending.remove(p.path) }
                    }
                }
            } finally { conn.disconnect() }
        } finally {
            synchronized(pending) { for (p in owned) if (pending[p.path]===done) pending.remove(p.path) }
            done.complete(Unit)
        }
    }
    private fun publish(p:Page, bytes:ByteArray) {
        val target = file(p)
        val tmp = File(dir,target.name+".part")
        try {
            tmp.outputStream().use { it.write(bytes,0,p.packed) }
            Files.move(tmp.toPath(),target.toPath(),StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING)
        } finally { tmp.delete() }
    }

    companion object {
        private val HASH = Regex("[0-9a-f]{64}")
        const val SIZE=165229046L
        const val URL_BASE="https://github.com/itachitama2020/AI-Wa-Aqimu-Al-Salah/releases/download/mushaf-v1/mushaf-v1.pack"
        private fun range(first:Long,last:Long) = (URI(URL_BASE).toURL().openConnection() as HttpURLConnection).apply {
            connectTimeout=15000
            readTimeout=35000
            useCaches=false
            setRequestProperty("Range","bytes=$first-$last")
            setRequestProperty("Accept-Encoding","identity")
            setRequestProperty("User-Agent","Wartil-Android")
        }
    }
}
