package org.aqimu.tilawa

import java.io.File
import java.nio.file.Files
import kotlinx.coroutines.*

fun main() = runBlocking {
    val update = PanelOwner()
    val share = PanelOwner()
    val inactive = update.capture()
    repeat(1_000) {
        update.watch(true)
        val firstVisit = update.capture()
        check(!inactive() && firstVisit() && !share.visible)
        update.watch(false)
        share.watch(true)
        check(!firstVisit() && !update.visible && share.visible)
        val sharing = share.capture()
        share.watch(false)
        update.watch(true)
        check(!sharing() && !firstVisit() && update.capture()())
        update.watch(false)
    }

    // Complete a delayed task only after the same panel has been reopened.
    update.watch(true)
    val owner = update.capture()
    val waiting = CompletableDeferred<Unit>()
    val stale = async(Dispatchers.Default) { waiting.await(); owner() }
    update.watch(false)
    update.watch(true)
    waiting.complete(Unit)
    check(!stale.await())

    val dir = Files.createTempDirectory("share-apk-test").toFile()
    try {
        val source = File(dir, "app.apk")
        val target = File(dir, "installed-28.apk")
        val part = File(dir, "installed-28.apk.part")
        val bytes = ByteArray(1_048_999) { (it * 31).toByte() }
        source.writeBytes(bytes)
        part.writeText("interrupted")
        target.writeText("short")
        coroutineScope {
            repeat(10) {
                launch(Dispatchers.IO) {
                    check(ApkShare.prepare(source, target).readBytes().contentEquals(bytes))
                }
            }
        }
        check(!part.exists())
        val cachedTime = target.lastModified()
        check(ApkShare.prepare(source, target).lastModified() == cachedTime)
        target.writeBytes(bytes.copyOf().apply { this[lastIndex] = 0 })
        check(!bytes.contentEquals(target.readBytes()) && target.length() == source.length())
        check(ApkShare.prepare(source, target).readBytes().contentEquals(bytes))
        check(runCatching { ApkShare.prepare(File(dir, "absent"), target) }.isFailure)
        check(target.readBytes().contentEquals(bytes))
        val unwritable = File(dir, "directory")
        check(unwritable.mkdir())
        File(unwritable, "kept").writeText("keep")
        check(runCatching { ApkShare.prepare(source, unwritable) }.isFailure)
        check(File(unwritable, "kept").readText() == "keep")
        check(!File(dir, "directory.part").exists())
        println("PASS: 1000 panel lifetimes, delayed result, 10 concurrent APK copies, cache, interrupted staging and failed publication")
    } finally {
        check(dir.deleteRecursively())
    }
}
