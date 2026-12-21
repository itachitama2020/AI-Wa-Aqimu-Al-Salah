package org.aqimu.tilawa

import java.io.ByteArrayInputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.nio.file.Files
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.*

fun main() = runBlocking {
    val root = Files.createTempDirectory("recitations-test").toFile()
    try {
        val originals = RecitationFiles(root, { id ->
            check(id=="hadr")
            File("app/src/main/assets/reciters/hadr.tsv").inputStream()
        }) { error("unexpected request") }
        val expected = setOf("hadr","m123","m152","m118","m119","m332","m5","m24","m30","m51","m53","m54","m76","m81","m102","m112")
        check(RecitationFiles.ids == expected)
        check(RecitationFiles.jobs.size == expected.size)
        val webCatalog = File("app/src/main/assets/downloads.js").readText().substringBefore("const voiceById")
        val rows = webCatalog.lines().filter { it.trimStart().startsWith("[\"") }
        check(rows.size == expected.size)
        for ((id, voice) in voiceIndex) {
            check(voice.chapter && RecitationFiles.jobs[if (id == "hadr") 833 else 1000 + id.drop(1).toInt()] == id)
            check(rows.single { it.contains("[\"$id\"") }.contains(",false,"))
            val urls = (1..114).map { originals.playback(id,"$it:1") }
            check(urls.distinct().size == 114 && urls.all { it.startsWith("https://") && it.endsWith(".mp3") })
        }
        check(runCatching { originals.playback("m123","115:1") }.isFailure)
        check(runCatching { originals.playback("../m123","1:1") }.isFailure)
        check(root.listFiles()!!.isEmpty())

        val bytes = ByteArray(67101) { (it * 17).toByte() }
        "ID3".toByteArray().copyInto(bytes)
        val calls = AtomicInteger()
        var cancel: () -> Unit = {}
        fun store() = RecitationFiles(root, { error("unexpected manifest") }) { url: URL ->
            val number = calls.incrementAndGet()
            val key = url.path.substringAfterLast('/').removeSuffix(".mp3").replace("opening","001").toInt() % 1000
            object : HttpURLConnection(url) {
                override fun connect() {}
                override fun disconnect() {}
                override fun usingProxy() = false
                override fun getResponseCode() = when {
                    key == 4 -> 429
                    key == 5 && number == 7 -> 503
                    else -> 200
                }
                override fun getContentLengthLong() = when (key) {
                    7 -> 123L
                    8 -> -1L
                    else -> bytes.size.toLong()
                }
                override fun getContentType() = if (key == 3) "text/html" else "audio/mpeg"
                override fun getInputStream(): ByteArrayInputStream {
                    if (key == 6) cancel()
                    return ByteArrayInputStream(when (key) {
                        2 -> bytes.reversedArray()
                        9 -> ByteArray(bytes.size).apply { this[208] = 0xff.toByte(); this[209] = 0xe3.toByte() }
                        10 -> ByteArray(bytes.size)
                        8 -> bytes.copyOf(bytes.size - 1)
                        else -> bytes
                    })
                }
            }
        }
        val cache = store()
        val old = File(root, "m152/001/001-stream.mp3")
        old.parentFile.mkdirs()
        old.writeBytes(bytes)
        File(old.path + ".size").writeText(bytes.size.toString())
        check(!cache.stored("m152","1:1") && cache.playback("m152","1:1").endsWith("/opening.mp3"))
        coroutineScope {
            repeat(10) {
                launch(Dispatchers.IO) { check(cache.ensure("m152","1:1").readBytes().contentEquals(bytes)) }
            }
        }
        val file = store().ensure("m152","1:1")
        check(calls.get()==1 && store().playback("m152","1:1")==file.absolutePath)
        check(!cache.stored("m118","1:1"))
        file.writeBytes(bytes.copyOf(bytes.size - 1))
        check(cache.playback("m152","1:1").startsWith("https://") && !cache.stored("m152","1:1"))
        check(cache.ensure("m152","1:1").readBytes().contentEquals(bytes))
        for (chapter in listOf(2,3,4,7)) {
            check(runCatching { cache.ensure("m123","$chapter:1") }.isFailure)
            check(!cache.stored("m123","$chapter:1"))
        }
        check(calls.get()==6)
        check(cache.ensure("m123","5:1").readBytes().contentEquals(bytes))
        check(calls.get()==8)
        check(cache.ensure("m53","9:1").readBytes()[208] == 0xff.toByte())
        check(runCatching { cache.ensure("m53","10:1") }.isFailure)
        val job = launch {
            cancel = {
                check(cache.playback("m118", "6:1").startsWith("https://"))
                coroutineContext.cancel()
            }
            cache.ensure("m118","6:1")
        }
        job.join()
        check(job.isCancelled && !cache.stored("m118","6:1"))
        check(runCatching { cache.ensure("m123","8:1") }.isFailure)
        check(!cache.stored("m123","8:1"))
        check(root.walk().none { it.name.endsWith(".part") })
        println("PASS ${voiceIndex.size} recitations, streaming, MPEG header and size, concurrent fetch, restart, cancellation, invalid content and retry")
    } finally { root.deleteRecursively() }
}
