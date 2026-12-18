package org.aqimu.tilawa

import java.io.File
import java.nio.file.Files

// JVM-only retention test. All files are synthetic and created in a fresh directory.
fun main() {
    val dir = Files.createTempDirectory("recording-retention-").toFile()
    try {
        val ranges = mutableSetOf<String>()
        fun archive() = RecordingArchive(dir) { keep -> ranges.retainAll(keep) }
        val recordings = archive()
        val expected = mutableListOf<File>()
        val base = 1760000000000L
        fun make(n: Int, time: Long): Pair<File, File> {
            val id = "$time-" + n.toString(16).padStart(32, '0')
            val part = File(dir, "$id.part")
            part.writeText("synthetic $n")
            check(part.setLastModified(time))
            return part to File(dir, "${id}_5000.m4a")
        }
        val extra = listOf("reader.json", "broken.m4a", "unfinished.part", "foreign.txt").map {
            File(dir, it).apply { writeText("keep") }
        }
        check(recordings.files().isEmpty())
        for (i in 1..125) {
            // Two equal timestamps, then the system clock repeatedly moves backwards.
            val time = base + (if (i <= 100) i else 201 - i) * 1000L
            val (part, file) = make(i, time)
            recordings.finish(part, file)
            ranges.add(file.name.substringBefore('_'))
            expected.add(0, file)
            if (expected.size > 100) check(!expected.removeAt(100).exists())
            check(recordings.files() == expected && !part.exists())
            check(ranges == expected.map { it.name.substringBefore('_') }.toSet())
            check(dir.listFiles()!!.size == expected.size + extra.size)
        }
        check(archive().files() == expected)
        val (empty, rejected) = make(126, base)
        empty.writeBytes(byteArrayOf())
        check(runCatching { recordings.finish(empty, rejected) }.isFailure)
        check(!rejected.exists() && recordings.files() == expected)

        // Simulate a crash after a valid rename but before pruning.
        val (part, newest) = make(127, base + 500000)
        check(part.renameTo(newest))
        expected.add(0, newest)
        val expired = expected.removeAt(100)
        check(archive().files() == expected && !expired.exists())
        check(expired.name.substringBefore('_') !in ranges)
        check(extra.all { it.readText() == "keep" })
        check(empty.exists())

        // Two owners may overlap briefly during Android activity recreation.
        val a = archive()
        val b = archive()
        val first = make(128, base)
        val second = make(129, base)
        val workers = listOf(
            kotlin.concurrent.thread { a.finish(first.first, first.second) },
            kotlin.concurrent.thread { b.finish(second.first, second.second) }
        )
        workers.forEach { it.join() }
        val kept = archive().files()
        check(kept.size == 100 && kept.take(2).toSet() == setOf(first.second, second.second))
        check(kept.drop(2) == expected.take(98))
        check(dir.listFiles()!!.size == extra.size + 101) // Includes the empty rejected temp.
        check(extra.all { it.readText() == "keep" })
        println("PASS: 125 synthetic captures, physical cap 100, ranges, clock rollback, restart, rejection, crash recovery and overlapping owners")
    } finally {
        check(dir.deleteRecursively())
    }
}
