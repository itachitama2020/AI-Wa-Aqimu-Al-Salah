package org.aqimu.tilawa

import kotlinx.coroutines.*
import java.io.*
import java.net.HttpURLConnection
import java.net.URI
import java.nio.file.Files
import java.security.MessageDigest

// Never opens a socket. Serve only the requested inclusive range from the local pack.
private class PackRanges(private val pack: File) {
    val requests = mutableListOf<LongRange>()
    var closed = 0
    var fault = ""

    fun open(first: Long, last: Long): HttpURLConnection {
        check(first in 0..last && last < pack.length())
        requests.add(first..last)
        val n = (last-first+1).toInt()
        val bytes = ByteArray(if (fault == "cut") n-1 else n)
        RandomAccessFile(pack, "r").use { it.seek(first); it.readFully(bytes) }
        if (fault == "corrupt") bytes[0] = (bytes[0].toInt() xor 127).toByte()
        return object : HttpURLConnection(URI("https://example.invalid/pack").toURL()) {
            override fun connect() = Unit
            override fun disconnect() { closed++ }
            override fun usingProxy() = false
            override fun getResponseCode() = if (fault == "ignored") 200 else 206
            override fun getContentLengthLong() = if (fault == "size") n+1L else n.toLong()
            override fun getHeaderField(name: String?) = when {
                name != "Content-Range" -> null
                fault == "range" -> "bytes $first-$last/1"
                else -> "bytes $first-$last/" + pack.length()
            }
            override fun getInputStream(): InputStream = ByteArrayInputStream(bytes)
        }
    }
}

fun main() = runBlocking {
    val root = Files.createTempDirectory("page-store-test").toFile()
    try {
        val index = File("app/src/main/assets/page-index.tsv")
        val store = PageStore(root, index.inputStream())
        val pages = store.pages
        check(pages.size == 1208 && pages.distinctBy { it.digest }.size == 1208)
        val expected = listOf("hafs", "tajweed").flatMap { edition ->
            (1..604).map { "pages/$edition/" + it.toString().padStart(3,'0') + ".svg" }
        }
        check(pages.map { it.path } == expected)
        check(pages.last().end == PageStore.SIZE)
        check(pages.zipWithNext().all { (a,b) -> b.offset-a.end in 0L..4096L })
        val hex = Regex("[0-9a-f]{64}")
        check(pages.all { store.byPath[it.path] == it && it.digest.matches(hex) })
        check(runCatching { PageStore(root, index.readLines().drop(1).joinToString("\n").byteInputStream()) }.isFailure)
        check(runCatching { PageStore(root, "bad index".byteInputStream()) }.isFailure)
        val pack = File(System.getenv("MUSHAF_PACK") ?: ".toolchain/page087/mushaf-v1.pack")
        if (!pack.exists()) {
            println("PASS: page index only. SKIP: local Mushaf pack not present.")
            return@runBlocking
        }
        check(pack.length() == PageStore.SIZE)
        val net = PackRanges(pack)
        val first = pages.first()
        check(!store.present(first) && store.read(first) == null)
        for (failure in listOf("ignored", "range", "size", "cut", "corrupt")) {
            net.fault = failure
            check(runCatching { store.fetch(listOf(first), open=net::open) }.exceptionOrNull() is IOException)
            check(!store.present(first))
        }
        net.fault = ""
        val badDigest = first.copy(digest = "0".repeat(64))
        val failure = runCatching { store.fetch(listOf(badDigest), open=net::open) }.exceptionOrNull()
        check(failure is IOException && !store.present(badDigest))
        val cancelled = launch {
            val owner = coroutineContext.job
            store.fetch(listOf(first)) { a,b -> net.open(a,b).also { owner.cancel() } }
        }
        cancelled.join()
        check(cancelled.isCancelled && !store.present(first))
        net.fault = "cut"
        check(runCatching { store.fetch(pages.take(2), open=net::open) }.exceptionOrNull() is IOException)
        check(store.present(first) && !store.present(pages[1]))
        net.fault = ""
        val count = net.requests.size
        store.fetch(listOf(first), open=net::open)
        check(net.requests.size == count)
        val file = File(root, first.digest + ".page")
        file.writeBytes(ByteArray(first.packed))
        check(store.read(first) == null)
        store.fetch(listOf(first), repair=true, open=net::open)
        check(store.read(first) != null && net.requests.size == count+1)

        // A foreground page request joining a batch must not issue another GET.
        val second = pages[1]
        val before = net.requests.size
        coroutineScope {
            store.fetch(listOf(second)) { a,b ->
                launch(start=CoroutineStart.UNDISPATCHED) { store.fetch(listOf(second), open=net::open) }
                net.open(a,b)
            }
        }
        check(net.requests.size == before+1 && net.requests.last() == second.offset until second.end)
        for (batch in pages.drop(2).chunked(20)) {
            store.fetch(batch, open=net::open)
            check(net.requests.last() == batch.first().offset until batch.last().end)
        }
        val complete = net.requests.size
        val reopened = PageStore(root, index.inputStream())
        val sha = MessageDigest.getInstance("SHA-256")
        for (page in reopened.pages) {
            val bytes = checkNotNull(reopened.read(page)) { page.path }
            check(bytes.size == page.bytes && sha.digest(bytes).joinToString("") { "%02x".format(it) } == page.digest)
            reopened.fetch(listOf(page), open=net::open)
        }
        check(net.requests.size == complete && net.closed == complete)
        check(root.list()!!.size == 1208 && root.list()!!.none { it.endsWith(".part") })
        println("PASS: 1208 page ranges, SHA-256, malformed replies, cancellation, resume, cache, repair, coalescing")
    } finally {
        check(root.deleteRecursively())
    }
}
