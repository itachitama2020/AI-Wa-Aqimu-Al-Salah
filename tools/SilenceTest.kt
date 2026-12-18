package org.aqimu.tilawa

fun main() = kotlinx.coroutines.runBlocking {
    val rate = 16000
    val silent = ShortArray(rate / 10)
    val ambient = ShortArray(silent.size) { if (it % 2 == 0) 50 else -50 }
    for (disabled in listOf(-1, 0, 1, 9, 301, Int.MAX_VALUE))
        check(SilenceDetector.create(rate, disabled) == null)
    for (seconds in 10..300) {
        val detector = checkNotNull(SilenceDetector.create(rate, seconds))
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
    val clock = RecognitionClock(22000L,true)
    val word = silent.copyOf().also { it[5]=123 }
    var delivered=0
    repeat(3000){clock.feed(silent){delivered++}}
    check(delivered==6)
    clock.feed(word){delivered++}
    check(delivered==8 && clock.sentMs==22800L)
    check(clock.recordingMs(22700L)==300000L && clock.recordingMs(22400L)==400L)
    val resumed = RecognitionClock(clock.sentMs,true)
    resumed.feed(word){check(it===word)}
    check(resumed.recordingMs(22900L)==100L)
    val exam = RecognitionClock(0,false)
    repeat(100){exam.feed(silent){}}
    check(exam.sentMs==10000L)
    println("Silence detection passed disabled, 10..300 s, interrupted silence, quiet background, partial reads and one-shot")
}
