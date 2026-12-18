package org.aqimu.tilawa

import java.io.*
import java.net.HttpURLConnection
import java.net.URI
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** Independent printed pages. No Hafs timings, glyphs or verse numbers are substituted. */
internal class EditionStore(
    private val root: File,
    private val manifest: (String) -> InputStream,
    private val open: (String) -> HttpURLConnection = { URI(it).toURL().openConnection() as HttpURLConnection }
) {
    companion object {
        val ids = listOf("warsh-kfqc","qalon-kfqc")
        private val hash = Regex("[0-9a-f]{64}")
        private const val BASE = "https://cdn.quran.ws/svg/pages/v1.1.1/"
    }
    private class Entry(val file:File, val length:Int, val sha:String, val surah:Int)
    private val catalogs = ConcurrentHashMap<String,List<Entry>>()
    private val locks = Array(16) { Mutex() }

    private fun entry(source:String, page:Int):Entry {
        require(source in ids && page in 1..604)
        return catalogs.computeIfAbsent(source) {
            val folder = File(root,source)
            manifest(source).bufferedReader().useLines { lines ->
                lines.mapIndexed { index, row ->
                    val cols = row.split('\t')
                    val size = cols[1].toInt()
                    val sha = cols[2]
                    val surah = cols[3].toInt()
                    require(cols[0].toInt() == index+1 && size in 1..4000000 &&
                        hash.matches(sha) && surah in 1..114)
                    Entry(File(folder,"$sha.gz"),size,sha,surah)
                }.toList().also { check(it.size==604) }
            }
        }[page-1]
    }
    fun present(source:String, page:Int) = entry(source,page).file.length()>0
    fun surah(source:String, page:Int) = entry(source,page).surah

    private fun verified(e:Entry, stream:InputStream):ByteArray {
        val bytes = ByteArray(e.length)
        DataInputStream(stream).use {
            it.readFully(bytes)
            if(it.read()!=-1) throw IOException("Extra page data")
        }
        val actual = MessageDigest.getInstance("SHA-256").digest(bytes)
        if (!actual.indices.all { i -> (actual[i].toInt() and 255) ==
            e.sha[2*i].digitToInt(16)*16 + e.sha[2*i+1].digitToInt(16) })
            throw IOException("Page verification failed")
        return bytes
    }
    fun read(source:String, page:Int):ByteArray? {
        val e = entry(source,page)
        if (!e.file.isFile) return null
        return try { e.file.inputStream().use { verified(e,GZIPInputStream(it)) } }
        catch (_:IOException) { null }
    }
    suspend fun ensure(source:String, page:Int) {
        val e = entry(source,page)
        locks[page%locks.size].withLock {
            if (read(source,page)!=null) return
            val number = page.toString().padStart(3,'0')
            val conn = open("$BASE$source/$number.svg")
            val bytes = try {
                conn.connectTimeout = 15000
                conn.readTimeout = 35000
                conn.useCaches = false
                conn.setRequestProperty("Accept-Encoding","gzip")
                if(conn.responseCode!=200) throw IOException("Missing edition page")
                conn.inputStream.use { raw ->
                    verified(e,if ("gzip".equals(conn.contentEncoding,true)) GZIPInputStream(raw) else raw)
                }
            } finally { conn.disconnect() }
            currentCoroutineContext().ensureActive()
            val folder = e.file.parentFile!!
            if(!folder.isDirectory && !folder.mkdirs() && !folder.isDirectory) throw IOException("Storage unavailable")
            val tmp = File(folder,e.file.name+".part")
            try {
                tmp.outputStream().use { raw -> GZIPOutputStream(raw).use { it.write(bytes) } }
                currentCoroutineContext().ensureActive()
                Files.move(tmp.toPath(),e.file.toPath(),StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING)
            } finally { tmp.delete() }
        }
    }
}
