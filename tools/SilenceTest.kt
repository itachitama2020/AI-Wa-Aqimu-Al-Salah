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
    // Align to 45 fbank frames (400 + 44*160 samples), then every 32
    // hops, without extra calls on each frame or a long wait on resume.
    val window = 400 + 44 * 160
    val stride = 32 * 160
    for (offset in 0L..1000L) {
        val first = RecognitionClock(offset, true).firstPacketSamples
        check(first in 1..RecognitionClock.PACKET_SAMPLES)
        check((window - offset * 16 - first) % RecognitionClock.PACKET_SAMPLES == 0L)
    }
    var oldDelay = 0
    val aligned = RecognitionClock(0L, true)
    var samples = 0
    var calls = 0
    repeat(100) { n ->
        val due = window + n * stride
        oldDelay += (1600 - due % 1600) % 1600
        while (samples < due) {
            val data = ShortArray(if (calls == 0) aligned.firstPacketSamples else RecognitionClock.PACKET_SAMPLES) { 500 }
            aligned.feed(data) { check(it === data); samples += it.size; calls++ }
        }
        check(samples == due)
    }
    check(calls == 201 && oldDelay == 55 * 16 * 100)
    val quietPacket = ShortArray(RecognitionClock.PACKET_SAMPLES)
    val before = aligned.sentMs
    repeat(60) { aligned.feed(quietPacket) {} }
    val tail = shortArrayOf(200, 1000, 20)
    val flushed = mutableListOf<ShortArray>()
    aligned.feed(tail) { flushed.add(it) }
    check(flushed.size == 2 && flushed.first() === quietPacket && flushed.last() === tail)
    check(aligned.recordingMs(aligned.sentMs) == before + 60 * 160)
    println("100 inference windows: queued 55 ms average -> 0 ms at packet boundaries; 201 calls, 1001 resume offsets")
    println("Silence detection passed disabled, 10..300 s, interrupted silence, quiet background, partial reads and one-shot")
}
