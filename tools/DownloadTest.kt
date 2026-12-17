package org.aqimu.tilawa

import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.*
import java.net.*
import java.nio.file.Files

// Run on a desktop JVM with UpdateDownload.kt and kotlinx-coroutines-core.
fun main() = runBlocking {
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
