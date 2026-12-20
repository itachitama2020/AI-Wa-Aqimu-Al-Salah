package org.aqimu.tilawa

// Recognition consumes mono 16 kHz blocks. The archive and the inactivity
// timer always see the unmodified microphone stream, including long silence.
internal class RecognitionClock(private val base: Long) {
    // Tilawa 2.4 at 16 kHz: 400 samples for the first frame, then a hop
    // of 160. The first 45 frames need 465 ms; later windows shift by 320 ms.
    // Align packet boundaries to those windows, including after a pause.
    companion object {
        const val PACKET_SAMPLES = 160 * 16
        const val QUEUE_PACKETS = 63 // ~10 s, same bounded PCM budget as before
    }
    val firstPacketSamples = (1 + (465L - 1 - base).mod(160L)).toInt() * 16
    private var samples = 0L
    val sentMs get() = base + samples / 16

    // Preserve every PCM sample, including silence. Only convert checker
    // timestamps to the local recording offset after pause/resume.
    suspend fun feed(block: ShortArray, push: suspend (ShortArray) -> Unit) {
        samples += block.size
        push(block)
    }
    fun recordingMs(engineMs: Long) = (engineMs - base).coerceAtLeast(0L)
}
