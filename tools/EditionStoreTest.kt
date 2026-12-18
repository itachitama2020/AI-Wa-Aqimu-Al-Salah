package org.aqimu.tilawa

import java.io.*
import java.net.HttpURLConnection
import java.net.URI
import java.nio.file.Files
import java.security.MessageDigest
import java.util.zip.GZIPOutputStream
import kotlinx.coroutines.*

fun main() = runBlocking {
    val root = Files.createTempDirectory("editions").toFile()
    try {
        val data = "<svg/>".toByteArray()
        val hash = MessageDigest.getInstance("SHA-256").digest(data).joinToString("") { "%02x".format(it) }
        val rows = (1..604).joinToString("\n") { "$it\t6\t$hash\t1" }
        var corrupt = true
        var calls = 0
        val store = EditionStore(root, { rows.byteInputStream() }) { url ->
            check(url=="https://cdn.quran.ws/svg/pages/v1.1.1/warsh-kfqc/001.svg")
            calls++
            object: HttpURLConnection(URI(url).toURL()) {
                override fun connect() = Unit
                override fun disconnect() = Unit
                override fun usingProxy() = false
                override fun getResponseCode() = 200
                override fun getContentEncoding() = "gzip"
                override fun getInputStream(): InputStream {
                    val out = ByteArrayOutputStream()
                    GZIPOutputStream(out).use { it.write(if(corrupt) ByteArray(6) else data) }
                    return out.toByteArray().inputStream()
                }
            }
        }
        val id = "warsh-kfqc"
        check(runCatching { store.ensure(id,1) }.isFailure && !store.present(id,1))
        corrupt = false
        coroutineScope { repeat(4){ launch(Dispatchers.IO){ store.ensure(id,1) } } }
        check(calls == 2 && store.read(id,1)!!.contentEquals(data))
        check(!store.present("qalon-kfqc",1))
        File(root,"$id/$hash.gz").writeBytes(ByteArray(4))
        check(store.read(id,1)==null)
        store.ensure(id,1)
        check(calls==3 && store.read(id,1)!!.contentEquals(data))
        check(runCatching { store.ensure("../",1) }.isFailure)
        check(runCatching { store.ensure(id,605) }.isFailure)
        val real = EditionStore(root,{ File("app/src/main/assets/editions/$it.tsv").inputStream() })
        for (source in EditionStore.ids) {
            check(real.surah(source,1)==1 && real.surah(source,604)==112)
            for (n in 1..604) check(real.surah(source,n) in 1..114)
        }
        check(ScanFiles.wordBooks.keys==setOf("classic","classic-color"))
        System.getenv("CLASSIC_PACKS")?.let { dir ->
            for ((name,book) in ScanFiles.wordBooks) {
                val pack=File(dir,"$name.pack")
                val digest=MessageDigest.getInstance("SHA-256")
                pack.inputStream().use { input ->
                    val buf=ByteArray(65536)
                    while(true) {
                        val n=input.read(buf)
                        if(n<0)break
                        digest.update(buf,0,n)
                    }
                }
                val target=File(root,digest.digest().joinToString("") { "%02x".format(it) }+".pack")
                pack.copyTo(target)
                check(book.ready(root)==target)
                book.download(root,{ check(it==100) }, { error("Redownload") })
                check(book.wordPage(root,0)==null && book.wordPage(root,605)==null)
                var count=0
                for(n in 1..604) {
                    val svg=checkNotNull(book.wordPage(root,n)).decodeToString()
                    check(svg.contains("data-classic=") && !svg.contains("<image"))
                    count+=Regex("data-word-verse=").findAll(svg).count()
                }
                check(count==77433+6236)
                println("$name: all 604 indexed pages, $count word and verse groups, no redownload")
            }
        }
        println("Optional edition indices, gzip, cancellation-safe writes, cache integrity and deduplication passed")
    } finally {root.deleteRecursively()}
}
