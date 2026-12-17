package org.aqimu.tilawa

fun main() {
    val rate = 16000
    val silent = ShortArray(rate / 10)
    val ambient = ShortArray(silent.size) { if (it % 2 == 0) 50 else -50 }
    for (seconds in 10..60) {
        val detector = SilenceDetector(rate, seconds)
        repeat(seconds * 10 - 1) { check(!detector.accept(silent)) }
        // Loud syllable near the end of a 100 ms block, split into two reads.
        val spoken = ShortArray(silent.size) { if (it < 1280) 0 else Short.MIN_VALUE }
        check(!detector.accept(spoken.copyOfRange(0, 1315)))
        check(!detector.accept(spoken.copyOfRange(1315, spoken.size)))
        repeat(seconds * 10 - 1) { check(!detector.accept(ambient)) }
        check(!detector.accept(ShortArray(1599)))
        check(detector.accept(ShortArray(1)))
        check(!detector.accept(silent))
    }
    println("Silence detection passed 10..60 s, interrupted silence, quiet background, partial reads and one-shot")
}
