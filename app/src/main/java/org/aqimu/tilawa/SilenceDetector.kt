package org.aqimu.tilawa

// Counts microphone samples, independent of recognition delays, confidence or
// repeated words. Use short windows so even brief syllables reset the timer.
internal class SilenceDetector private constructor(rate: Int, seconds: Int) {
    companion object {
        val allowedSeconds = 10..300
        fun create(rate: Int, seconds: Int): SilenceDetector? =
            if (seconds in allowedSeconds) SilenceDetector(rate, seconds) else null
    }
    private val window = rate / 50
    private val limit = rate * seconds
    private var quiet = 0
    private var samples = 0
    private var energy = 0L

    fun accept(pcm: ShortArray): Boolean {
        if (quiet >= limit) return false
        for (sample in pcm) {
            energy += sample * sample
            if (++samples < window) continue
            // Approximately -50 dBFS RMS for signed 16-bit mono PCM.
            quiet = if (energy < window * 100L * 100L) quiet + window else 0
            samples = 0
            energy = 0L
            if (quiet >= limit) return true
        }
        return false
    }
}
