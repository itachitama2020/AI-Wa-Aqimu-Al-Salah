package org.aqimu.tilawa

// Recognition consumes mono 16 kHz blocks. The archive and the inactivity
// timer always see the unmodified microphone stream, including long silence.
internal class RecognitionClock(private val base: Long, private val compress: Boolean) {
    // Tilawa 2.4 at 16 kHz: 400 samples for the first frame, then a hop
    // of 160. The first 45 frames need 465 ms; later windows shift by 320 ms.
    // Align packet boundaries to those windows, including after a pause.
    // Discarding whole quiet packets cannot change that alignment.
    companion object {
        const val PACKET_SAMPLES = 160 * 16
        const val QUEUE_PACKETS = 63 // ~10 s, same bounded PCM budget as before
    }
    val firstPacketSamples = (1 + (465L - 1 - base).mod(160L)).toInt() * 16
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
            if (quiet - block.size >= 9600) {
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
