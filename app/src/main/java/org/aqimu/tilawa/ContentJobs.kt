package org.aqimu.tilawa

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.SystemClock
import java.io.File
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import org.json.JSONObject

/** Pages and each opted-in reader or edition resume independently. Disk is authoritative,
 * preferences are just an inexpensive progress snapshot for the settings UI. */
class ContentJobs : JobService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val tasks = mutableMapOf<Int, Job>()

    override fun onStartJob(params: JobParameters): Boolean {
        val id = params.jobId
        val source = sources.getOrNull(id - FIRST) ?: return false
        tasks.remove(id)?.cancel()
        tasks[id] = scope.launch {
            val retry = withContext(Dispatchers.IO) {
                if (!enabled(this@ContentJobs, source)) return@withContext false
                val state = prefs(this@ContentJobs)
                state.edit().remove("$source.error").apply()
                var last = -1L
                fun progress(n: Int) {
                    val now = SystemClock.elapsedRealtime()
                    if (last < 0 || now - last >= 2000 || n == total(source)) {
                        state.edit().putInt("$source.count", n).apply()
                        last = now
                    }
                }
                try {
                    when (source) {
                        PAGES -> downloadPages(::progress)
                        in EditionStore.ids -> downloadEdition(source, ::progress)
                        else -> downloadAudio(source, ::progress)
                    }
                    false
                } catch (e: Exception) {
                    ensureActive()
                    if (!enabled(this@ContentJobs, source)) return@withContext false
                    val message = if (e.message.orEmpty().contains("ENOSPC"))
                        "المساحة غير كافية. حرّر مساحة لاستئناف التنزيل."
                    else "تعذّر التنزيل. سنحاول مجددًا على شبكة غير محدودة."
                    state.edit().putString("$source.error", message).apply()
                    true
                }
            }
            ensureActive()
            tasks.remove(id)
            jobFinished(params, retry)
        }
        return true
    }

    override fun onStopJob(params: JobParameters): Boolean {
        tasks.remove(params.jobId)?.cancel()
        // A system interruption is resumable. JobScheduler.cancel overrides this
        // for explicit opt-outs, which are also checked before each transfer.
        return true
    }
    override fun onDestroy() { scope.cancel(); super.onDestroy() }

    private suspend fun downloadPages(progress: (Int) -> Unit) {
        val cache = store(this)
        val missing = cache.pages.filterNot(cache::present)
            .sortedBy { if (it.path.startsWith("pages/tajweed/")) 0 else 1 }
        val initial = cache.pages.size - missing.size
        progress(initial)
        var i = 0
        while (i < missing.size) {
            currentCoroutineContext().ensureActive()
            // Never include a cached page in the HTTP range. A foreground read
            // may also have filled part of this run after the initial scan.
            var end = i + 1
            while (end < missing.size && end - i < 16 &&
                missing[end].offset - missing[end-1].end in 0L..4096L) end++
            cache.fetch(missing.subList(i, end))
            check(cache.present(missing[i])) { "Missing page after download" }
            do { i++ } while (i < end && cache.present(missing[i]))
            progress(initial + i)
        }
    }

    private suspend fun downloadEdition(source: String, progress: (Int) -> Unit) {
        val cache = editions(this)
        val missing = (1..total(source)).filterNot { page ->
            currentCoroutineContext().ensureActive()
            cache.present(source, page)
        }
        downloadMissing(source, missing, progress) { page -> cache.ensure(source, page) }
    }

    private suspend fun downloadAudio(source: String, progress: (Int) -> Unit) {
        val counts = assets.open("verse-counts.txt").bufferedReader().use { it.readText().trim().split(',') }
        val missing = ArrayList<String>()
        for ((chapter, count) in counts.withIndex()) {
            currentCoroutineContext().ensureActive()
            for (verse in 1..count.toInt()) {
                val key = "${chapter+1}:$verse"
                if (!RecitationCache.stored(this, source, key)) missing.add(key)
            }
        }
        downloadMissing(source, missing, progress) { key -> RecitationCache.ensure(this, source, key) }
    }

    private suspend fun <T> downloadMissing(source: String, missing: List<T>, progress: (Int) -> Unit,
                                            fetch: suspend (T) -> Unit) {
        var n = total(source) - missing.size
        progress(n)
        for (key in missing) {
            // One background transfer across all optional readers and editions.
            optional.withPermit {
                currentCoroutineContext().ensureActive()
                if (!enabled(this, source)) return
                fetch(key)
            }
            progress(++n)
        }
    }

    companion object {
        private const val FIRST = 821
        private const val PAGES = "pages"
        // Persisted job IDs 821 (pages), 822–824 (readers), 825+ (editions).
        private val sources = listOf(PAGES) + RecitationCache.ids + EditionStore.ids
        private val optional = Semaphore(1)
        private val pageLock = Any()
        private val editionLock = Any()
        @Volatile private var editionCache: EditionStore? = null
        @Volatile private var pageCache: PageStore? = null

        internal fun editions(c: Context): EditionStore = editionCache ?: synchronized(editionLock) {
            editionCache ?: EditionStore(File(c.noBackupFilesDir,"editions"),
                { source -> c.assets.open("editions/$source.tsv") }).also { editionCache = it }
        }

        internal fun store(c: Context): PageStore = pageCache ?: synchronized(pageLock) {
            pageCache ?: PageStore(File(c.noBackupFilesDir, "pages"), c.assets.open("page-index.tsv")).also { cache ->
                for (name in listOf("tajweed", "hafs")) {
                    val page = cache.byPath.getValue("pages/$name/001.svg")
                    if (!cache.present(page)) c.assets.open("first-$name.bin").use { cache.seed(page, it.readBytes()) }
                }
                val state = prefs(c)
                if (state.getInt("pages.count", 0) < 2) state.edit().putInt("pages.count", 2).apply()
                pageCache = cache
            }
        }

        private fun prefs(c: Context) = c.getSharedPreferences("content-jobs", Context.MODE_PRIVATE)
        private fun total(source: String) = when (source) {
            PAGES -> 1208
            in EditionStore.ids -> 604
            else -> 6236
        }
        private fun enabled(c: Context, source: String) =
            source == PAGES || prefs(c).getBoolean("$source.enabled", false)

        fun isSelected(c:Context, source:String) = source in EditionStore.ids && enabled(c, source)

        fun status(c: Context): String {
            val state = prefs(c)
            val json = JSONObject()
            for (source in sources) json.put(source, JSONObject()
                .put("enabled", enabled(c, source))
                .put("count", state.getInt("$source.count", 0))
                .put("total", total(source))
                .put("error", state.getString("$source.error", "")))
            return json.toString()
        }

        @Synchronized fun schedule(c: Context, updated: Boolean = false) {
            for (source in sources) {
                if (!enabled(c, source)) continue
                if (!updated && prefs(c).getInt("$source.count", 0) == total(source)) continue
                enqueue(c, source)
            }
        }

        @Synchronized fun select(c: Context, source: String, on: Boolean) {
            if (source !in sources || (source == PAGES && !on)) return
            val state = prefs(c)
            val failed = !state.getString("$source.error", "").isNullOrEmpty()
            val edit = state.edit().remove("$source.error")
            if (source != PAGES) edit.putBoolean("$source.enabled", on)
            edit.apply()
            if (on) enqueue(c, source, retry = failed)
            else c.getSystemService(JobScheduler::class.java).cancel(FIRST + sources.indexOf(source))
        }

        private fun enqueue(c: Context, source: String, retry: Boolean = false) {
            val id = FIRST + sources.indexOf(source)
            val result = runCatching {
                val jobs = c.getSystemService(JobScheduler::class.java)
                // A manual retry replaces a backed-off job with the same ID.
                if (!retry && jobs.getPendingJob(id) != null) return
                jobs.schedule(JobInfo.Builder(id, ComponentName(c, ContentJobs::class.java))
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_UNMETERED)
                    .setRequiresStorageNotLow(true)
                    .setPersisted(true)
                    .setBackoffCriteria(60_000L, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
                    .build())
            }.getOrNull()
            if (result != JobScheduler.RESULT_SUCCESS) prefs(c).edit()
                .putString("$source.error", "تعذّرت جدولة التنزيل. حاول مجددًا.").apply()
        }
    }
}

class ContentReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        val token = goAsync()
        val app = context.applicationContext
        CoroutineScope(Dispatchers.IO).launch {
            try { ContentJobs.schedule(app, updated = true) } finally { token.finish() }
        }
    }
}
