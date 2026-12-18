package org.aqimu.tilawa

import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.security.MessageDigest
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** Hash-verified, resumable files. Legacy PDFs and word packs use distinct namespaces. */
internal class ScanFiles(
    val url: String, private val bytes: Long, private val sha: String, private val first: Int
) {
    companion object {
        private const val BASE = "https://github.com/itachitama2020/AI-Wa-Aqimu-Al-Salah/releases/download/v0.8.11/"
        val wordBooks = mapOf(
            "classic" to ScanFiles(BASE+"classic.pack",47577011L,"b49667892913bfbad106af82f772cdb940b44120b8f3774d1ff2b1bebdb1f5f8",0),
            "classic-color" to ScanFiles(BASE+"classic-color.pack",48049216L,"bb9f141c96e2802e281e85609557de055e426c108b22a6fa77226fcc542303aa",0)
        )
        val books = mapOf(
            "hafs-old" to ScanFiles("https://archive.org/download/holy-quran-pdf/%D9%85%D8%B5%D8%AD%D9%81%20%D8%A7%D9%84%D9%85%D8%AF%D9%8A%D9%86%D8%A9%20%D8%A7%D9%84%D8%A7%D9%95%D8%B5%D8%AF%D8%A7%D8%B1%20%D8%A7%D9%84%D9%82%D8%AF%D9%8A%D9%85.pdf",
                100348997L,"c3d68d9a85e7ab8fea022da42b480e923b4f81f3e6d72d1d3cd6b8b778b26988",4),
            "tajweed-old" to ScanFiles("https://media.way2quran.com/quran-pdf/%D9%85%D8%B5%D8%AD%D9%81-%D8%A7%D9%84%D8%AA%D8%AC%D9%88%D9%8A%D8%AF.pdf",
                201651504L,"af68e20caa6282d0e2af2c05f5fd821c618be344eb1b6ab70efd5c9c1b9406d6",10)
        )
    }
    private val lock = Mutex()
    private fun target(root: File) = File(root,if (first==0) "$sha.pack" else "$sha.pdf")

    // Each page has its own gzip member. Read two offsets, never expand the book.
    fun wordPage(root: File, number: Int): ByteArray? {
        if (first!=0 || number !in 1..604) return null
        val file = ready(root) ?: return null
        return java.io.RandomAccessFile(file,"r").use { input ->
            input.seek(4L*(number-1))
            val start = input.readInt()
            val end = input.readInt()
            if (start < 2420 || end <= start || end > bytes || end-start > 512*1024) return null
            input.seek(start.toLong())
            val compressed=ByteArray(end-start)
            input.readFully(compressed)
            java.util.zip.GZIPInputStream(compressed.inputStream()).use { it.readBytes() }
        }
    }
    fun pageIndex(number: Int): Int {
        require(number in 1..604)
        return first - 1 + number - 1
    }
    fun ready(root: File): File? = target(root).takeIf { it.length() == bytes }
    suspend fun download(root: File, progress: (Int)->Unit,
                         connect: ()->HttpURLConnection = {
        (URI(url).toURL().openConnection() as HttpURLConnection).apply {
            connectTimeout=15_000
            readTimeout=45_000
            setRequestProperty("User-Agent","Wartil-Android")
        }
    }) = lock.withLock {
        if (ready(root)==null) {
            val partial = File(root,"$sha.part")
            receiveUpdate(partial, bytes, connect, {
                progress(minOf(99,(100*it/bytes).toInt()))
            }, { _,_ -> }, chunkSize=8L*1024*1024)
            val md = MessageDigest.getInstance("SHA-256")
            partial.inputStream().use { input ->
                val buf=ByteArray(65536)
                while (true) {
                    currentCoroutineContext().ensureActive()
                    val n=input.read(buf)
                    if (n<0) break
                    md.update(buf,0,n)
                }
            }
            if (partial.length()!=bytes || md.digest().joinToString("") { "%02x".format(it) }!=sha) {
                partial.delete()
                progress(0)
                throw IOException("Unexpected edition digest")
            }
            currentCoroutineContext().ensureActive()
            Files.move(partial.toPath(),target(root).toPath(), StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING)
        }
        progress(100)
    }
}
