package org.aqimu.tilawa

import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.*
import java.net.*
import java.nio.file.Files

// Run on a desktop JVM with UpdateDownload.kt and kotlinx-coroutines-core.
fun main() = runBlocking {
    for (abi in listOf("arm64-v8a","armeabi-v7a","x86","x86_64")) {
        val apk = "Warattil-Al-Quran-AI-$abi.apk"
        check(updateAsset(arrayOf(abi), setOf(UNIVERSAL_APK,apk)) == apk)
        check(updateAsset(arrayOf(abi), setOf(UNIVERSAL_APK)) == UNIVERSAL_APK)
        check(updateAsset(arrayOf(abi), setOf(apk)) == apk)
    }
    check(updateAsset(arrayOf("unknown"), setOf(UNIVERSAL_APK)) == UNIVERSAL_APK)
    check(runCatching { updateAsset(arrayOf("arm64-v8a"),setOf("../unknown.apk")) }.isFailure)
    val data = ByteArray(384123) { (it*31).toByte() }
    val server = HttpServer.create(InetSocketAddress("127.0.0.1",0),0)
    val temp = Files.createTempDirectory("wartil-test").toFile()
    val part = temp.resolve("test.part.apk")
    val requests = mutableListOf<String?>()
    server.createContext("/") { exchange ->
        exchange.use {
            val range = it.requestHeaders.getFirst("Range")
            requests.add(range)
            val mode = it.requestURI.path
            val ignore = mode=="/ignore" || mode=="/fullInterrupted"
            val start = if (ignore || range==null) 0 else range.substringAfter("=").substringBefore("-").toInt()
            if (mode=="/limit") {
                it.sendResponseHeaders(429,-1)
                return@use
            }
            val status = if(ignore) 200 else 206
            val last = if(status==200) data.lastIndex else range!!.substringAfter("-").toInt()
            val pos = if(mode=="/wrong") start-1 else start
            if(status==206) it.responseHeaders.add("Content-Range","bytes $pos-$last/${data.size}")
            it.sendResponseHeaders(status,(last+1-start).toLong())
            val bytes = if((mode=="/break" && start==0) || mode=="/fullInterrupted") 81320 else last+1-start
            runCatching { it.responseBody.use { out -> out.write(data,start,bytes) } }
        }
    }
    server.start()
    suspend fun receive(path:String, onProgress:(Long)->Unit = {}) {
        receiveUpdate(part,data.size.toLong(),{
            (URI("http://127.0.0.1:${server.address.port}/$path").toURL().openConnection() as HttpURLConnection)
                .apply { readTimeout=2000 }
        },onProgress,{_,_->},if(path=="chunks") 100000L else 500000L)
    }
    try {
        receive("break")
        check(requests==listOf("bytes=0-384122","bytes=81320-384122") && part.readBytes().contentEquals(data))
        part.writeBytes(data.copyOf(30201))
        receive("ignore")
        check(part.readBytes().contentEquals(data))
        part.writeBytes(data.copyOf(190000))
        val dropped = launch {
            receiveUpdate(part, data.size.toLong(), {
                (URI("http://127.0.0.1:${server.address.port}/fullInterrupted")
                    .toURL().openConnection() as HttpURLConnection).apply { readTimeout=2000 }
            }, { check(it >= 190000L) }, { _, _ -> cancel() })
        }
        dropped.join()
        check(dropped.isCancelled && part.readBytes().contentEquals(data.copyOf(190000)))
        receive("resume")
        check(requests.last()=="bytes=190000-384122" && part.readBytes().contentEquals(data))
        part.writeBytes(data.copyOf(8722))
        for(path in listOf("wrong","limit")) {
            check(runCatching { receive(path) }.exceptionOrNull() is UpdateProblem)
            check(part.readBytes().contentEquals(data.copyOf(8722)))
        }
        val job=launch { receive("resume") { if(it>8722)cancel() } }
        job.join()
        val offset=part.length()
        check(job.isCancelled && offset in 8723L until data.size.toLong())
        receive("resume")
        check(requests.last()=="bytes=$offset-384122" && part.readBytes().contentEquals(data))
        part.delete()
        receive("chunks")
        check(requests.takeLast(4)==listOf("bytes=0-99999","bytes=100000-199999","bytes=200000-299999","bytes=300000-384122"))
        check(part.readBytes().contentEquals(data))
        // A new APK can move the unchanged compressed pages to a new offset.
        val first = "assets/pages/hafs/001.svg".toByteArray()
        first.copyInto(data, startIndex = 0, destinationOffset = 40500)
        val pages = data.copyOfRange(40500,350000)
        val hash = java.security.MessageDigest.getInstance("SHA-256")
            .digest(pages).joinToString("") { "%02x".format(it) }
        val old = temp.resolve("installed.apk")
        old.writeBytes(ByteArray(65530) + pages + ByteArray(40))
        val plan = PageHint(40500, pages.size.toLong(), hash)
        check(pageHint("notes\n" + plan.marker, data.size.toLong()) == plan)
        check(pageHint(plan.marker, 350000L) == null)
        check(pageHint("no hint", data.size.toLong()) == null)
        suspend fun upgrade(hint: PageHint, progress: (Long) -> Unit = {}) {
            receiveUpdate(part, data.size.toLong(), {
                URI("http://127.0.0.1:${server.address.port}/upgrade").toURL().openConnection() as HttpURLConnection
            }, progress, {_,_->}, installed=old, hint=hint)
            check(part.readBytes().contentEquals(data))
        }
        part.delete()
        requests.clear()
        upgrade(plan)
        check(requests == listOf("bytes=0-40499","bytes=350000-384122"))
        part.writeBytes(data.copyOf(40500))
        requests.clear()
        val interrupted = launch { upgrade(plan) { if (it > 40500) cancel() } }
        interrupted.join()
        check(interrupted.isCancelled && part.length() in 40501L until 350000L)
        upgrade(plan)
        check(requests == listOf("bytes=350000-384122"))
        requests.clear()
        part.delete()
        upgrade(plan.copy(hash="0".repeat(64)))
        check(requests == listOf("bytes=0-40499","bytes=40500-384122"))
        "lib/arm64-v8a/libonnxruntime.so".toByteArray().copyInto(data,40500)
        val libs = data.copyOfRange(40500,350000)
        old.writeBytes(ByteArray(65499) + libs + ByteArray(50))
        val native = plan.copy(libraries=true, hash=java.security.MessageDigest.getInstance("SHA-256")
            .digest(libs).joinToString("") { "%02x".format(it) })
        check(pageHint(native.marker, data.size.toLong()) == native)
        part.delete()
        requests.clear()
        upgrade(native)
        check(requests == listOf("bytes=0-40499","bytes=350000-384122"))
        println("PASS: native library reuse")
        println("PASS: relocated APK pages, interruption, resume, bad hash and full fallback")
        val count=requests.size
        receive("resume")
        check(requests.size==count)
        println("PASS: chunks, interrupted GET, 206 resume, 200 restart, bad range, HTTP 429, cancellation, complete file")
    } finally {
        server.stop(0)
        part.delete()
        temp.delete()
    }
}
