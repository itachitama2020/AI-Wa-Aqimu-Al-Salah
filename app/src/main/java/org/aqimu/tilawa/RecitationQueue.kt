package org.aqimu.tilawa

/** One counter for each level. Zero repeats forever. Manual jumps stay in the selected scope. */
internal class RecitationQueue(val keys: List<String>, val breaks: Set<Int> = emptySet()) {
    companion object { const val LIMIT = 12_472 }
    init {
        require(keys.size in 1..LIMIT)
        require(breaks.all { it in keys.indices })
    }
    var index = 0
        private set
    var gapMs = 0L
        private set
    val key get() = keys[index]
    var each = 1
    var count = 1
    private var repeats = 0
    private var rounds = 0

    fun move(delta: Int): Boolean {
        if (index + delta !in keys.indices) return false
        index += delta
        repeats = 0
        gapMs = 0L
        return true
    }

    fun advance(delaySeconds: Int = 0): Boolean {
        gapMs = delaySeconds * 1000L
        if (each == 0 || ++repeats < each) return true
        if (!move(1)) {
            if (count != 0 && ++rounds >= count) {
                gapMs = 0L
                return false
            }
            move(-index)
        }
        // A break marks the entry into a segment, including an optional wrap.
        // A repeat of the same verse never re-enters that segment.
        gapMs = if (index in breaks) 5000L else delaySeconds * 1000L
        return true
    }
}

/** Monotonic countdown. Preparing a source may overlap the wait, but pausing freezes it. */
internal class RecitationGap {
    private var duration = 0L
    private var startAt: Long? = null
    val pending get() = duration > 0L
    fun start(ms: Long, now: Long) {
        duration = ms
        startAt = now
    }
    fun remaining(now: Long) = (duration - (now - (startAt ?: now))).coerceAtLeast(0L)
    fun freeze(now: Long) {
        duration = remaining(now)
        startAt = null
    }
    fun clear() {
        duration = 0L
        startAt = null
    }
}
