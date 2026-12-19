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
        private const val FRAME_MS = 20
        private const val FRAME = FRAME_MS * 16
    }
    val firstPacketSamples = (1 + (465L - 1 - base).mod(160L)).toInt() * 16
    private var samples = 0L
    private var quiet = 0L
    private var lead: ShortArray? = null
    private var removed = 0L
    private val gaps = mutableListOf<Pair<Long,Long>>()
    val sentMs get() = base + samples / 16

    // A cumulative speech estimate on the engine timeline, local to this
    // capture. Retain ~41 s of timestamps, not audio. One producer (feed)
    // and one reader (position callbacks), with no lock across pushAudio.
    private val voice = LongArray(2048)
    private var frames = 0L
    private var count = 0
    private var sum = 0L
    private var energy = 0L
    private var changes = 0L
    private var previousSample = 0

    @Synchronized
    private fun measure(block: ShortArray) {
        for (sample in block) {
            val x = sample.toInt()
            sum += x
            energy += x * x
            if (count != 0) {
                val delta = x.toLong() - previousSample
                changes += delta * delta
            }
            previousSample = x
            if (++count < FRAME) continue
            // Remove DC and reject quiet frames, isolated clicks and
            // predominantly high-frequency hiss. Not a phoneme classifier.
            val ac = energy - sum * sum / FRAME
            val voiced = ac >= FRAME * 120L * 120 && changes < ac
            val total = voice[(frames % voice.size).toInt()]
            frames++
            voice[(frames % voice.size).toInt()] = total + if (voiced) FRAME_MS else 0
            count = 0
            sum = 0L
            energy = 0L
            changes = 0L
        }
    }

    @Synchronized
    fun voiceMs(engineMs: Long): Long {
        if (engineMs <= base) return 0L
        val ms = engineMs - base
        val frame = minOf(ms / FRAME_MS, frames)
        if (frames - frame >= voice.size) return 0L // stale packet, no evidence
        val total = voice[(frame % voice.size).toInt()]
        if (frame == frames || voice[((frame + 1) % voice.size).toInt()] == total) return total
        return total + ms % FRAME_MS
    }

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
                measure(previous)
                samples += previous.size
                push(previous)
            }
        }
        measure(block)
        samples += block.size
        push(block)
    }
    fun recordingMs(engineMs: Long): Long = synchronized(gaps) {
        (engineMs - base).coerceAtLeast(0L) + (gaps.lastOrNull { it.first <= engineMs }?.second ?: 0L)
    }
}
