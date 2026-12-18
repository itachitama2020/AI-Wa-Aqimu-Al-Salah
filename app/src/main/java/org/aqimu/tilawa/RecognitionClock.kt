package org.aqimu.tilawa

// Recognition consumes mono 16 kHz blocks. The archive and the inactivity
// timer always see the unmodified microphone stream, including long silence.
internal class RecognitionClock(private val base: Long, private val compress: Boolean) {
    private var samples = 0L
    private var quiet = 0L
    private var lead: ShortArray? = null
    private var removed = 0L
    private val gaps = mutableListOf<Pair<Long,Long>>()
    val sentMs get() = base + samples / 16

    private fun silent(block: ShortArray): Boolean {
        // Keep even a brief quiet syllable. A breath must not remove speech.
        for (value in block) if (value.toInt() !in -96..96) return false
        return true
    }

    suspend fun feed(block: ShortArray, push: suspend (ShortArray) -> Unit) {
        if (compress && silent(block)) {
            quiet += block.size
            if (quiet > 9600) {
                removed += lead?.size ?: 0
                lead = block
                return
            }
        } else {
            quiet = 0
            lead?.let { previous ->
                synchronized(gaps) { gaps.add(sentMs to removed / 16) }
                lead = null
                samples += previous.size
                push(previous)
            }
        }
        samples += block.size
        push(block)
    }
    fun recordingMs(engineMs: Long): Long = synchronized(gaps) {
        (engineMs - base).coerceAtLeast(0L) + (gaps.lastOrNull { it.first <= engineMs }?.second ?: 0L)
    }
}
