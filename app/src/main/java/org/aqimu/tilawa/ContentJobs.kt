package org.aqimu.tilawa

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.os.SystemClock
import java.io.File
import java.util.concurrent.ConcurrentHashMap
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
        val source = jobs[id] ?: return false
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
                        in builtIn -> downloadPages(source)
                        in EditionStore.ids -> downloadEdition(source, ::progress)
                        in ScanFiles.wordBooks -> optional.withPermit {
                            if (enabled(this@ContentJobs,source)) ScanFiles.wordBooks.getValue(source).download(noBackupFilesDir,::progress)
                        }
                        else -> downloadAudio(source)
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
            // A request can arrive between the final disk scan and this callback.
            val added = source in RecitationCache.ids && enabled(this@ContentJobs, source) &&
                prefs(this@ContentJobs).getInt("$source.count", 0) < 114
            jobFinished(params, retry || added)
        }.also { task ->
            running[source] = task
            task.invokeOnCompletion { running.remove(source, task) }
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

    private suspend fun downloadPages(source: String) {
        val cache = store(this, source == MONO)
        val missing = synchronized(pageLock) { pendingPages(this, source).toList() }
        var i = 0
        while (i < missing.size) {
            currentCoroutineContext().ensureActive()
            // Never include a cached page in the HTTP range. A foreground read
            // may also have filled part of this run after the initial scan.
            var end = i + 1
            while (end < missing.size && end - i < 16 &&
                missing[end].offset - missing[end-1].end in 0L..4096L) end++
            val batch = missing.subList(i, end)
            pagePermit.withPermit {
                if (!enabled(this, source)) return
                try {
                    cache.fetch(batch)
                } finally {
                    // A cancelled range can still have published complete pages.
                    synchronized(pageLock) {
                        val pending = pendingPages(this, source)
                        if (pending.removeAll(batch.filter(cache::present).toSet()))
                            reportPages(this, source, pending.size)
                    }
                }
            }
            check(cache.present(missing[i])) { "Missing page after download" }
            do { i++ } while (i < end && cache.present(missing[i]))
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

    private suspend fun downloadAudio(source: String) = audioPermit.withPermit {
        val state = prefs(this@ContentJobs)
        val stored = mutableSetOf<String>()
        for (chapter in 1..114) {
            currentCoroutineContext().ensureActive()
            if (RecitationCache.stored(this@ContentJobs, source, "$chapter:1")) stored.add(chapter.toString())
        }
        while (true) {
            currentCoroutineContext().ensureActive()
            val next = synchronized(Companion) {
                // Playback can finish a concurrent on-demand download.
                stored.addAll(state.getStringSet("$source.stored",emptySet()).orEmpty()
                    .filter { it !in stored && RecitationCache.stored(this@ContentJobs,source,"$it:1") })
                val all = state.getBoolean("$source.enabled", false)
                val pending = state.getStringSet("$source.pending", emptySet()).orEmpty() - stored
                state.edit().putInt("$source.count", stored.size)
                    .putStringSet("$source.stored", stored.toSet())
                    .putStringSet("$source.pending", pending).apply()
                if (all) (1..114).firstOrNull { it.toString() !in stored } else pending.minOfOrNull { it.toInt() }
            } ?: break
            optional.withPermit {
                currentCoroutineContext().ensureActive()
                if (state.getBoolean("$source.enabled", false) ||
                    state.getStringSet("$source.pending", emptySet()).orEmpty().contains(next.toString())) {
                    RecitationCache.ensure(this@ContentJobs, source, "$next:1")
                    stored.add(next.toString())
                }
            }
        }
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
        private const val PRINT = "print"
        private const val COLOR = "color"
        private const val MONO = "mono"
        // Job IDs are persisted by Android. Legacy 821 now only owns Hafs.
        private val jobs = mapOf(
            821 to PRINT,
            825 to "warsh-kfqc", 826 to "qalon-kfqc", 827 to COLOR, 828 to MONO,
            831 to "classic", 832 to "classic-color"
        ) + RecitationFiles.jobs
        private val jobIds = jobs.entries.associate { (id, source) -> source to id }
        private val builtIn = listOf(PRINT, COLOR, MONO)
        private val sources = jobs.values
        private val running = ConcurrentHashMap<String, Job>()
        private val pagePermit = Semaphore(1)
        private val optional = Semaphore(1)
        private val audioPermit = Semaphore(1)
        private val pageLock = Any()
        private val pending = mutableMapOf<String, MutableSet<PageStore.Page>>()
        private val editionLock = Any()
        @Volatile private var editionCache: EditionStore? = null
        @Volatile private var pageCache: PageStore? = null
        @Volatile private var monoCache: PageStore? = null

        internal fun editions(c: Context): EditionStore = editionCache ?: synchronized(editionLock) {
            val app = c.applicationContext
            editionCache ?: EditionStore(File(app.noBackupFilesDir,"editions"),
                { source -> app.assets.open("editions/$source.tsv") }).also { editionCache = it }
        }

        // Mono uses the same upstream page numbering but has its own files,
        // in-flight transfers and progress. Never fall back to the color cache.
        internal fun store(c: Context, mono: Boolean = false): PageStore {
            fun current() = if (mono) monoCache else pageCache
            return current() ?: synchronized(pageLock) {
                val dir = if (mono) "pages-mono" else "pages"
                current() ?: PageStore(File(c.noBackupFilesDir, dir), c.assets.open("page-index.tsv")).also { cache ->
                    val folders = if (mono) listOf("tajweed") else listOf("tajweed", "hafs")
                    for (name in folders) {
                        val page = cache.byPath.getValue("pages/$name/001.svg")
                        if (!cache.present(page)) c.assets.open("first-$name.bin").use { cache.seed(page, it.readBytes()) }
                    }
                    if (mono) monoCache = cache else pageCache = cache
                }
            }
        }

        private fun prefs(c: Context) = c.getSharedPreferences("content-jobs", Context.MODE_PRIVATE)
        private fun total(source: String) = when(source) {
            in RecitationCache.ids -> 114
            in ScanFiles.wordBooks -> 100
            else -> 604
        }
        private fun directory(source: String) = if (source == PRINT) "pages/hafs/" else "pages/tajweed/"
        // Guarded by pageLock. One scan per directory, then constant-time
        // updates shared by foreground requests and the background worker.
        private fun pendingPages(c: Context, key: String) = pending.getOrPut(key) {
            val cache = store(c, key == MONO)
            val folder = directory(key)
            cache.pages.filterTo(linkedSetOf()) { it.path.startsWith(folder) && !cache.present(it) }
                .also { reportPages(c, key, it.size) }
        }
        private fun reportPages(c: Context, key: String, remaining: Int) {
            val edit = prefs(c).edit().putInt("$key.count", total(key) - remaining)
            if (remaining == 0) edit.remove("$key.error")
            edit.apply()
        }
        fun pageFetched(c: Context, path: String) {
            val source = when {
                path.startsWith("pages/mono/") -> MONO
                path.startsWith(directory(PRINT)) -> PRINT
                path.startsWith(directory(COLOR)) -> COLOR
                else -> return
            }
            val cache = store(c, source == MONO)
            val page = cache.byPath[path.replaceFirst("pages/mono/", "pages/tajweed/")] ?: return
            synchronized(pageLock) {
                val left = pendingPages(c, source)
                if (cache.present(page) && left.remove(page)) reportPages(c, source, left.size)
            }
        }
        // Only regular Madinah Hafs is automatic. Old implicit defaults had no
        // preference key, so explicit starts and stops survive this migration.
        private fun requested(state: SharedPreferences, source: String) =
            state.getBoolean("$source.enabled", source == PRINT)

        private fun enabled(c: Context, source: String) =
            requested(prefs(c), source) ||
                (source in RecitationCache.ids && !prefs(c).getStringSet("$source.pending", emptySet()).isNullOrEmpty())

        fun isSelected(c:Context, source:String) = source in EditionStore.ids && enabled(c, source)

        @Synchronized fun playbackStored(c: Context, source: String, chapter: String) {
            val state = prefs(c)
            val have = state.getStringSet("$source.stored",emptySet()).orEmpty() + chapter
            val pending = state.getStringSet("$source.pending",emptySet()).orEmpty() - chapter
            state.edit().putStringSet("$source.stored",have).putInt("$source.count",have.size)
                .putStringSet("$source.pending",pending).apply()
        }

        fun status(c: Context): String {
            val state = prefs(c)
            val json = JSONObject()
            for (source in sources) {
                val on = enabled(c, source)
                val count = state.getInt("$source.count", 0)
                json.put(source, JSONObject()
                    .put("enabled", requested(state, source))
                    .put("active", on && count < total(source) && running[source]?.isActive == true)
                    .put("count", count)
                    .put("total", total(source))
                    .put("error", if (on) state.getString("$source.error", "") else ""))
                if (source in RecitationCache.ids) {
                    val audio = json.getJSONObject(source)
                    for (key in listOf("pending", "stored")) {
                        val values = state.getStringSet("$source.$key", emptySet()).orEmpty()
                        if (values.isNotEmpty()) audio.put(key, org.json.JSONArray(values.toList()))
                    }
                }
            }
            return json.toString()
        }

        @Synchronized fun schedule(c: Context, updated: Boolean = false) {
            val state = prefs(c)
            // Pre-beta downloads counted chapters without listing individual files.
            if (!state.getBoolean("chapterInventoryV1", false)) {
                val inventory = state.edit()
                for (id in RecitationCache.ids) {
                    if (state.getInt("$id.count", 0) == 0) continue
                    val have = (1..114).filter { RecitationCache.stored(c,id,"$it:1") }.map { it.toString() }.toSet()
                    inventory.putStringSet("$id.stored",have).putInt("$id.count",have.size)
                }
                inventory.putBoolean("chapterInventoryV1", true).apply()
            }
            // One-time split from 0.8.8. Import verified local data, never
            // download it again just to give the two modes independent files.
            if (state.contains("pages.count")) {
                val mono = store(c,true)
                val original = store(c)
                for (p in mono.pages) {
                    if (!p.path.startsWith("pages/tajweed/") || mono.present(p)) continue
                    original.importInto(mono,p)
                }
            }
            // Never divide the old combined count. Either directory might be
            // complete while the other contains just the bundled first page.
            runCatching {
                synchronized(pageLock) {
                    for (key in builtIn) pendingPages(c, key)
                    if (state.contains("pages.count") || state.contains("pages.error"))
                        state.edit().remove("pages.count").remove("pages.error").apply()
                }
            }
            for ((id, source) in jobs) {
                if (!enabled(c, source)) {
                    // Retire persisted jobs from the old three-edition default.
                    if (updated && (source == COLOR || source == MONO))
                        c.getSystemService(JobScheduler::class.java).cancel(id)
                    continue
                }
                val scan=ScanFiles.wordBooks[source]
                if (scan!=null) {
                    if (scan.ready(c.noBackupFilesDir)!=null) {
                        if (state.getInt("$source.count",0)!=100) state.edit().putInt("$source.count",100).apply()
                        continue
                    }
                    if (state.getInt("$source.count",0)==100) state.edit().remove("$source.count").apply()
                }
                if (state.getInt("$source.count", 0) == total(source)) {
                    if (id == 821 && updated) c.getSystemService(JobScheduler::class.java).cancel(id)
                    continue
                }
                enqueue(c, source)
            }
        }

        @Synchronized fun select(c: Context, request: String, on: Boolean) {
            val source = request.substringBefore(':')
            if (source !in sources) return
            val state = prefs(c)
            val failed = !state.getString("$source.error", "").isNullOrEmpty()
            if (request != source) {
                if (source !in RecitationCache.ids || state.getBoolean("$source.enabled", false)) return
                val chapter = request.substringAfter(':').toIntOrNull() ?: return
                if (chapter !in 1..114) return
                val pending = state.getStringSet("$source.pending", emptySet()).orEmpty().toMutableSet()
                if (on) pending.add(chapter.toString()) else pending.remove(chapter.toString())
                state.edit().putStringSet("$source.pending", pending).remove("$source.error").apply()
                if (pending.isEmpty()) c.getSystemService(JobScheduler::class.java).cancel(jobIds.getValue(source))
                else enqueue(c, source, retry = failed)
                return
            }
            state.edit().putBoolean("$source.enabled", on).remove("$source.error").remove("$source.pending").apply()
            if (!on) {
                c.getSystemService(JobScheduler::class.java).cancel(jobIds.getValue(source))
            } else {
                if (source in builtIn && state.getInt("$source.count", 0) == total(source)) return
                enqueue(c, source, retry = failed)
            }
        }

        private fun enqueue(c: Context, source: String, retry: Boolean = false) {
            val id = jobIds.getValue(source)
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
