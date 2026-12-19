package org.aqimu.tilawa

import java.io.DataInputStream
import java.io.InputStream

/** Signed, per-recording timing table. Only the current chapter is decoded. */
internal class ChapterClock private constructor(private val times: IntArray) {
    val count get() = times.size / 2
    // Include the original opening (including basmala when present), never synthesize it.
    fun startMs(verse: Int) = if (verse == 1) 0 else times[verse * 2 - 2]
    fun span(verse: Int): Long {
        val end = if (verse == count) times.last() else startMs(verse + 1)
        return (end - startMs(verse)).toLong()
    }

    companion object {
        fun read(input: InputStream, chapter: Int): ChapterClock {
            require(chapter in 1..114)
            val data = DataInputStream(input)
            val prefix = (chapter - 1) * 4
            require(data.skipBytes(prefix) == prefix)
            val skip = data.readInt() - prefix - 4
            require(skip >= 0 && data.skipBytes(skip) == skip)
            val count = data.readInt()
            require(count in 1..286)
            val values = IntArray(count * 2) { data.readInt() }
            for (i in values.indices step 2) {
                require(values[i] >= 0 && values[i] < values[i + 1])
                require(i == 0 || values[i - 1] <= values[i])
            }
            return ChapterClock(values)
        }
    }
}
