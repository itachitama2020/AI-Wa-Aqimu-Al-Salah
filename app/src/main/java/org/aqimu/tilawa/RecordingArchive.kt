package org.aqimu.tilawa

import java.io.File

/**
 * One owner for completed audio and its retention policy. A recorded date
 * always comes from the id. Only the private file's mtime is used for order
 * so repeated captures after a backwards clock change stay ahead of old ones.
 */
internal class RecordingArchive(private val dir: File, private val retainRanges: (Set<String>) -> Unit) {
    private companion object {
        const val LIMIT = 100
        val record = Regex("[0-9]{13}-[a-f0-9]{32}_[0-9]{1,9}\\.m4a")
        val lock = Any() // One directory, even across Activity recreation.
    }

    private fun ordered(): List<Pair<File, Long>>? = dir.listFiles()?.asSequence()
        ?.filter { record.matches(it.name) && it.isFile }
        ?.map { it to it.lastModified() }
        ?.sortedWith(compareByDescending<Pair<File, Long>> { it.second }.thenByDescending { it.first.name })
        ?.toList()

    // Called only after the encoder, fsync and MediaExtractor checks succeed.
    fun finish(temp: File, target: File) = synchronized(lock) {
        require(temp.parentFile == dir && target.parentFile == dir && record.matches(target.name))
        require(temp.name == target.name.substringBefore('_') + ".part" && temp.length() > 0)
        val prior = checkNotNull(ordered())
        check(!target.exists())
        val newest = prior.firstOrNull()?.second
        if (newest != null && temp.lastModified() <= newest) {
            // Allow filesystems which round modification times to whole seconds.
            check(temp.setLastModified(newest + 1000) && temp.lastModified() > newest)
        }
        check(temp.renameTo(target))
        if (prior.size >= LIMIT) trim(listOf(target) + prior.map { it.first })
    }

    // Recover if the process was interrupted between rename and pruning.
    // Never infer that every range is orphaned when enumeration failed.
    fun files(): List<File> = synchronized(lock) {
        val files = ordered()?.map { it.first }.orEmpty()
        if (files.size > LIMIT) trim(files) else files
    }

    private fun trim(files: List<File>): List<File> {
        for (i in LIMIT until files.size) files[i].delete()
        val kept = files.take(LIMIT)
        retainRanges(kept.mapTo(HashSet()) { it.name.substringBefore('_') })
        return kept
    }
}
