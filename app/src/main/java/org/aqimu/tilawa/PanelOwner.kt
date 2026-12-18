package org.aqimu.tilawa

// Every visit is a new identity. The JS revision also protects the gap between
// posting evaluateJavascript and delivery on the WebView event loop.
internal class PanelOwner {
    @Volatile private var current: Visit? = null
    val visible: Boolean get() = current != null

    inner class Visit(val revision: Int) : () -> Boolean {
        override fun invoke() = current === this
    }

    fun watch(enabled: Boolean, revision: Int = 0) {
        current = if (enabled) Visit(revision) else null
    }

    fun capture(): Visit = current ?: Visit(-1)
}
