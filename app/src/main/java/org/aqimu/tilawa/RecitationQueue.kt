package org.aqimu.tilawa

/** One counter for each level. Zero repeats forever. Manual jumps stay in the selected scope. */
internal class RecitationQueue(val keys: List<String>) {
    init { require(keys.size in 1..6236) }
    var index = 0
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
        return true
    }

    fun advance(): Boolean {
        if (each == 0 || ++repeats < each) return true
        if (move(1)) return true
        if (count != 0 && ++rounds >= count) return false
        return move(-index)
    }
}
