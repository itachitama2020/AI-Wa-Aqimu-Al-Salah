package org.aqimu.tilawa

import java.io.ByteArrayInputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.nio.file.Files
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.*

fun main() = runBlocking {
    val root = Files.createTempDirectory("recitations-test").toFile()
    try {
        val manifests = File("app/src/main/assets/reciters")
        val originals = RecitationFiles(root, { File(manifests, "$it.tsv").inputStream() }) { error("unexpected request") }
        val sources = mapOf("afasy" to "Alafasy_64kbps", "husary" to "Husary_64kbps", "salama" to "Yaser_Salamah_128kbps")
        check(RecitationFiles.ids.containsAll(sources.keys))
        check(RecitationFiles.jobs.size == RecitationFiles.ids.size)
        check(RecitationFiles.jobs[824] == "salama" && 833 !in RecitationFiles.jobs)
        check(voiceIndex.size == 23 && voiceIndex.values.none { it.chapter && !it.timed })
        for (id in listOf("hadr","california","m4")) {
            check(id !in RecitationFiles.ids && runCatching { originals.playback(id,"1:1") }.isFailure)
        }
        check(File(manifests, "amaher.tsv").useLines { it.first() } == "001001\t90341\tb3b5c0d3875d9a24eb3c5441cb0727b5")
        check(File(manifests, "ashuraim.tsv").useLines { it.first() } == "001001\t44870\t4c76edc2d85f4cedb5272abb1aebfca4")
        val webCatalog = File("app/src/main/assets/downloads.js").readText().substringBefore("const voiceById")
        val keys = File(manifests, "afasy.tsv").readLines().map { it.substringBefore('\t') }
        for ((id, voice) in voiceIndex) {
            check(webCatalog.contains("[\"$id\""))
            if (voice.chapter) {
                val urls = (1..114).map { originals.playback(id,"$it:1") }
                check(urls.distinct().size == 114 && urls.all { it.startsWith("https://") && it.endsWith(".mp3") })
            } else {
                check(File(manifests,"$id.tsv").readLines().map { it.substringBefore('\t') } == keys)
                check(originals.playback(id,"114:6").endsWith("/114006.mp3"))
            }
        }
        val timing = File(manifests, "m152.idx").readBytes()
        check(voiceIndex.getValue("m152").timed)
        val order = keys.map { it.take(3).toInt().toString()+":"+it.takeLast(3).toInt() }
        var previous=0
        for ((index,key) in order.withIndex()) {
            val clip = RecitationClip.read(timing.inputStream(),key,order,index)
            if (key.endsWith(":1")) {
                val single = RecitationClip.read(timing.inputStream(),key,listOf(key),0)
                check(clip.offset<=single.offset && clip.end==single.end)
                if (key=="97:1") check(clip.offset<single.offset)
            } else check(clip.offset>=previous)
            previous=clip.end
        }
        check(runCatching { RecitationClip.read(timing.inputStream(),"1:8",order,0) }.isFailure)
        val rows = sources.map { (id, folder) ->
            val lines = File(manifests, "$id.tsv").readLines()
            check(lines.size == 6236)
            for (key in listOf("1:1", "2:255", "114:6")) {
                val name = key.split(':').joinToString("") { it.padStart(3, '0') }
                check(originals.playback(id, key) == "https://everyayah.com/data/$folder/$name.mp3")
            }
            lines.map { it.substringBefore('\t') }
        }
        check(rows.distinct().size == 1 && rows[0].distinct().size == 6236)
        check(runCatching { originals.playback("afasy","2:287") }.isFailure)
        check(runCatching { originals.playback("../salama","1:1") }.isFailure)
        check(root.listFiles()!!.isEmpty())

        val bytes = ByteArray(67101) { (it * 17).toByte() }
        val md5 = MessageDigest.getInstance("MD5").digest(bytes).joinToString("") { "%02x".format(it) }
        val tsv = (1..8).joinToString("\n") { "00100$it\t${bytes.size}\t$md5" }
        val calls = AtomicInteger()
        var cancel: () -> Unit = {}
        fun store() = RecitationFiles(root, { tsv.byteInputStream() }) { url: URL ->
            val number = calls.incrementAndGet()
            val key = url.path.substringAfterLast('/').removeSuffix(".mp3").toInt() % 1000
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
                        8 -> bytes.copyOf(bytes.size - 1)
                        else -> bytes
                    })
                }
            }
        }
        val cache = store()
        coroutineScope {
            repeat(10) {
                launch(Dispatchers.IO) { check(cache.ensure("salama","1:1").readBytes().contentEquals(bytes)) }
            }
        }
        val file = store().ensure("salama","1:1")
        check(calls.get()==1 && store().playback("salama","1:1")==file.absolutePath)
        check(!cache.stored("husary","1:1"))
        file.writeBytes(bytes.reversedArray())
        check(cache.playback("salama","1:1").startsWith("https://") && !cache.stored("salama","1:1"))
        check(cache.ensure("salama","1:1").readBytes().contentEquals(bytes))
        for (verse in listOf(2,3,4,7)) {
            check(runCatching { cache.ensure("afasy","1:$verse") }.isFailure)
            check(!cache.stored("afasy","1:$verse"))
        }
        check(calls.get()==6)
        check(cache.ensure("afasy","1:5").readBytes().contentEquals(bytes))
        check(calls.get()==8)
        val job = launch {
            cancel = {
                check(cache.playback("husary", "1:6").startsWith("https://"))
                coroutineContext.cancel()
            }
            cache.ensure("husary","1:6")
        }
        job.join()
        check(job.isCancelled && !cache.stored("husary","1:6"))
        check(runCatching { cache.ensure("afasy","1:8") }.isFailure)
        check(!cache.stored("afasy","1:8"))
        check(root.walk().none { it.name.endsWith(".part") })
        println("PASS ${voiceIndex.size} recitations, streaming, digest, concurrent fetch, restart, cancellation, invalid content and retry")
    } finally { root.deleteRecursively() }
}
