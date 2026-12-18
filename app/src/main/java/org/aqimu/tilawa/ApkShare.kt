package org.aqimu.tilawa

import java.io.DataInputStream
import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

// Several Activity instances may briefly coexist. Stage the APK privately so
// no chooser can read a half-written file, even after interruption or ENOSPC.
internal object ApkShare {
    private val lock = Mutex()

    // A prior build can share the same version code and length. Validate a
    // cache hit off the main thread without retaining either APK in memory.
    private suspend fun matches(source: File, target: File, length: Long): Boolean {
        if (target.length() != length) return false
        val task = currentCoroutineContext()
        DataInputStream(source.inputStream()).use { left ->
            DataInputStream(target.inputStream()).use { right ->
                val a = ByteArray(65536)
                val b = ByteArray(a.size)
                var remaining = length
                while (remaining > 0) {
                    task.ensureActive()
                    val n = minOf(remaining, a.size.toLong()).toInt()
                    left.readFully(a, 0, n)
                    right.readFully(b, 0, n)
                    if (!a.contentEquals(b)) return false
                    remaining -= n
                }
                return true
            }
        }
    }

    suspend fun prepare(source: File, target: File): File = lock.withLock {
        val length = source.length()
        require(length > 0)
        if (matches(source, target, length)) return@withLock target
        val part = File(target.parentFile, target.name + ".part")
        try {
            val task = currentCoroutineContext()
            source.inputStream().use { input ->
                part.outputStream().use { output ->
                    val buffer = ByteArray(65536)
                    while (true) {
                        task.ensureActive()
                        val n = input.read(buffer)
                        if (n < 0) break
                        output.write(buffer, 0, n)
                    }
                }
            }
            task.ensureActive()
            check(part.length() == length)
            Files.move(part.toPath(), target.toPath(),
                StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
            target
        } finally {
            part.delete()
        }
    }
}
