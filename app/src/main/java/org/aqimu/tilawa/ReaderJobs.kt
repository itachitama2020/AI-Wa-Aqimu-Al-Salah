package org.aqimu.tilawa

import android.app.*
import android.app.job.*
import android.content.*
import android.content.pm.PackageManager
import androidx.core.content.FileProvider
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject
import java.io.File
import java.net.URL
import javax.net.ssl.HttpsURLConnection
import java.security.MessageDigest

@Suppress("DEPRECATION")
class ReaderJobs : JobService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val tasks = mutableMapOf<Int, Job>()

    override fun onStartJob(params: JobParameters): Boolean {
        tasks[params.jobId] = scope.launch {
            runCatching {
                withContext(Dispatchers.IO) {
                    val settings = prefs(this@ReaderJobs)
                    if (params.jobId == BACKUP) {
                        val owner = cloudOwner(this@ReaderJobs) ?: return@withContext
                        if (!claimWindow(this@ReaderJobs, BACKUP)) return@withContext
                        try {
                            uploadScheduled(this@ReaderJobs, owner)
                        } catch (e: Exception) {
                            ensureActive()
                            if (owner == cloudOwner(this@ReaderJobs)) {
                                cloudError(this@ReaderJobs, "تعذّر النسخ التلقائي. تحقق من الاتصال وأعد تفعيل الخيار بحساب Drive نفسه.")
                            }
                            if (e.message != "consent") throw e
                        }
                    } else {
                        val mode = settings.getString("update","manual")
                        if (mode == "manual" || !claimWindow(this@ReaderJobs, UPDATE)) return@withContext
                        val release = latest(this@ReaderJobs) ?: return@withContext
                        if (ready(this@ReaderJobs)==release) return@withContext
                        ensureActive()
                        if (mode != updateMode(this@ReaderJobs)) return@withContext
                        if (mode == "auto") UpdateTransfer.run(this@ReaderJobs, release)
                        else UpdateTransfer.available(this@ReaderJobs, release.tag)
                    }
                }
            }
            ensureActive()
            tasks.remove(params.jobId)
            // Periodic jobs recur naturally. Do not schedule extra retries between windows.
            jobFinished(params, false)
        }
        return true
    }
    override fun onStopJob(params: JobParameters): Boolean {
        tasks.remove(params.jobId)?.cancel()
        return false
    }
    override fun onDestroy() { scope.cancel(); super.onDestroy() }

    companion object {
        private const val BACKUP = 811
        private const val UPDATE = 812
        private const val STABLE = "Warattil-Quran-AI"
        private const val STABLE_REPO = "itachitama2020/$STABLE"
        private const val STABLE_ROOT = "https://github.com/$STABLE_REPO/releases"
        private const val STABLE_LINK = "$STABLE_ROOT/latest/download/$STABLE.apk"
        private val stableLock = Mutex()
        fun officialLink() = if (BuildConfig.DISTRIBUTION == "$STABLE-Beta") STABLE_LINK else ""
        private const val REPO = "itachitama2020/" + BuildConfig.DISTRIBUTION
        private const val FILE = BuildConfig.DISTRIBUTION + ".apk"
        private const val MIME = "application/vnd.android.package-archive"
        private const val ROOT = "https://github.com/$REPO/releases"
        private fun prefs(c: Context) = c.getSharedPreferences("services",0)
        private fun installed(c: Context) = c.packageManager.getPackageInfo(c.packageName,PackageManager.GET_SIGNATURES)
        // Local snapshots from older versions confer neither cloud consent nor a Drive success date.
        private fun cloud(c: Context) = c.getSharedPreferences("drive", Context.MODE_PRIVATE)
        fun cloudOwner(c: Context) = cloud(c).getString("owner", null)
        fun backupMode(c: Context) = if (cloudOwner(c) == null) "manual" else "auto"
        // An installed app's version is stable for this process. The synchronous
        // WebView bridge only needs the name, never a certificate or a copy of
        // the whole preferences map (which can include an update descriptor).
        @Volatile private var versionName: String? = null
        private fun installedVersion(c: Context) = versionName ?:
            checkNotNull(c.packageManager.getPackageInfo(c.packageName, 0).versionName).also { versionName = it }
        fun options(c: Context): String = JSONObject()
            .put("audioNotice", prefs(c).getBoolean("audioNotice", false))
            .put("update", updateMode(c))
            .put("version", installedVersion(c))
            .put("backup", backupMode(c))
            .put("last", cloud(c).getLong("last", 0L))
            .put("backupError", cloud(c).getString("error", ""))
            .toString()
        fun updateMode(c: Context) = prefs(c).getString("update", "manual") ?: "manual"

        fun restoreUpdateMode(c: Context, update: String?) {
            if (update != null && update != updateMode(c)) {
                prefs(c).edit().putString("update", update).apply()
                schedule(c, "update")
            }
        }

        fun alreadySaved(c: Context, owner: String, fingerprint: String) =
            cloud(c).getString("savedOwner", null) == owner &&
                cloud(c).getString("fingerprint", null) == fingerprint

        fun cloudSaved(c: Context, owner: String, fingerprint: String, switchingAccount: Boolean = false) {
            val changes = cloud(c).edit().putLong("last", System.currentTimeMillis()).remove("error")
            if (switchingAccount || cloudOwner(c) == null || owner == cloudOwner(c)) {
                changes.putString("savedOwner", owner).putString("fingerprint", fingerprint)
            }
            changes.apply()
        }
        fun cloudError(c: Context, reason: String) {
            cloud(c).edit().putString("error", reason).apply()
        }
        fun clearCloudError(c: Context) {
            cloud(c).edit().remove("error").apply()
        }
        fun manualBackup(c: Context, persistBeforeRestore: Boolean = false) {
            val edit = cloud(c).edit().remove("owner").remove("error")
            // On the IO dispatcher, durably revoke the old destination before
            // replacing the reader state, including if the process is killed.
            if (persistBeforeRestore) check(edit.commit()) else edit.apply()
            // Without an owner even an already queued job returns without uploading.
            runCatching { c.getSystemService(JobScheduler::class.java).cancel(BACKUP) }
        }
        fun enableCloud(c: Context, owner: String) {
            cloud(c).edit().putString("owner", owner).apply()
            try {
                schedule(c, "backup")
            } catch (failure: Exception) {
                manualBackup(c)
                throw IllegalStateException("schedule", failure)
            }
        }

        private fun period(id: Int) = if (id == BACKUP) SchedulePolicy.BACKUP_PERIOD else SchedulePolicy.UPDATE_PERIOD

        @Synchronized private fun claimWindow(c: Context, id: Int): Boolean {
            val store = c.getSharedPreferences("periodic", Context.MODE_PRIVATE)
            val now = System.currentTimeMillis()
            val key = id.toString()
            if (!SchedulePolicy.newWindow(now, store.getLong(key, 0), period(id))) return false
            return store.edit().putLong(key, now).commit()
        }

        @Synchronized fun schedule(c: Context, changed: String = "") {
            val scheduler = c.getSystemService(JobScheduler::class.java)
            for ((key,id) in listOf("backup" to BACKUP,"update" to UPDATE)) {
                if (changed.isNotEmpty() && changed != key) continue
                val mode = if (id == BACKUP) backupMode(c) else updateMode(c)
                if (mode == "manual") {
                    scheduler.cancel(id)
                    continue
                }
                val pending = scheduler.getPendingJob(id)
                if (pending?.intervalMillis == period(id) && pending.extras.getString("mode") == mode) continue
                val job = JobInfo.Builder(id,ComponentName(c,ReaderJobs::class.java))
                    .setPeriodic(period(id), 5L * 60_000).setPersisted(true)
                    .setExtras(android.os.PersistableBundle().apply { putString("mode", mode) })
                if (id == BACKUP) job.setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                if (id == UPDATE) job.setRequiredNetworkType(if (mode=="auto")
                    JobInfo.NETWORK_TYPE_UNMETERED else JobInfo.NETWORK_TYPE_ANY)
                check(scheduler.schedule(job.build()) == JobScheduler.RESULT_SUCCESS)
            }
        }
        private fun folder(c: Context) = File(c.cacheDir,"application").apply { mkdirs() }
        private fun uri(c: Context,file: File) = FileProvider.getUriForFile(c,c.packageName+".backup",file)

        fun action(a: MainActivity, key: String, value: String, scope: CoroutineScope,
                   report: (String)->Unit, current: (() -> Boolean)? = null): Job =
            scope.launch {
                fun visible() = current?.invoke() != false && !a.isFinishing && !a.isDestroyed
                fun say(message: String) { if (visible()) report(message) }
                try {
                    when(key) {
                        "audioNotice" -> prefs(a).edit().putBoolean("audioNotice",true).apply()
                        "update" -> {
                            require(value=="manual" || value=="auto" || value=="notify")
                            prefs(a).edit().putString(key,value).apply()
                            withContext(Dispatchers.IO) { schedule(a,key) }
                            if (!visible() || updateMode(a) != value) return@launch
                            if (value!="manual") a.requestDownloadNotifications()
                            say("تم حفظ الخيار.")
                        }
                        "officialDownload" -> if (officialLink().isNotEmpty() && visible() && a.hasWindowFocus()) {
                            a.startActivity(Intent(Intent.ACTION_VIEW, android.net.Uri.parse(STABLE_LINK)))
                        }
                        "link","apk" -> {
                            val official = value == "official" && officialLink().isNotEmpty()
                            require(value.isEmpty() || official)
                            val share = Intent(Intent.ACTION_SEND)
                            val file = if (official) "$STABLE.apk" else FILE
                            if (key=="link") {
                                val label = if (official) "وَرَتِّلِ الْقُرْآنَ AI" else a.applicationInfo.loadLabel(a.packageManager)
                                val url = if (official) STABLE_LINK else "$ROOT/latest/download/$FILE"
                                share.setType("text/plain").putExtra(Intent.EXTRA_TEXT,"$label\n$url")
                            } else {
                                say(if (official) "جارٍ تجهيز أحدث نسخة رسمية والتحقق منها…" else "جارٍ تجهيز ملف التطبيق…")
                                val apk = withContext(Dispatchers.IO) {
                                    if (official) stableApk(a)
                                    else ApkShare.prepare(File(a.applicationInfo.sourceDir), File(folder(a), "installed-" + installed(a).versionCode + ".apk"))
                                }
                                share.setType(MIME).putExtra(Intent.EXTRA_STREAM,FileProvider.getUriForFile(a,a.packageName+".backup",apk,file)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                            }
                            if (visible() && a.hasWindowFocus())
                                a.startActivity(Intent.createChooser(share,"مشاركة التطبيق"))
                        }
                        "install" -> install(a, ::say)
                        "notifications" -> if (visible() && a.hasWindowFocus()) a.startActivity(Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                            .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, a.packageName))
                        "check" -> {
                            if (UpdateTransfer.busy) { say("التنزيل مستمر في الخلفية."); return@launch }
                            say("جارٍ التحقق من الإصدار…")
                            val release = withContext(Dispatchers.IO) {
                                try {
                                    latest(a)
                                } catch (offline: java.io.IOException) {
                                    ensureActive()
                                    // Only fall back on transport failures. install() still
                                    // checks digest, version, package name and signer.
                                    if (offline is javax.net.ssl.SSLException || offline is UpdateProblem) throw offline
                                    ready(a) ?: throw offline
                                }
                            }
                            if (UpdateTransfer.busy) return@launch
                            if (release==null) { say("لا يتوفر إصدار أحدث."); return@launch }
                            if (a.isFinishing || a.isDestroyed || !a.hasWindowFocus()) {
                                say("عُد إلى شاشة التحديثات واضغط التنزيل للمتابعة.")
                                return@launch
                            }
                            if (ready(a) == release) { install(a, ::say); return@launch }
                            a.startForegroundService(Intent(a,UpdateService::class.java)
                                .putExtra("release",release.pack()))
                            say("بدأ تنزيل التحديث في الخلفية.")
                            if (visible()) a.requestDownloadNotifications()
                        }
                    }
                } catch (e: Exception) {
                    if (e is CancellationException) throw e
                    say(if (key=="check") updateReason(e) else "تعذر إتمام العملية. تحقق من الاتصال والمساحة المتاحة.")
                }
            }
        internal fun unpack(raw: String): Release = readRelease(JSONObject(raw))
        private fun readRelease(json: JSONObject, cleanup: Boolean = false): Release {
            require(cleanup || json.optString("asset", FILE) == FILE)
            return release(json.getString("tag"), json.getLong("size"), json.getString("digest")).copy(pages=json.optString("pages"))
        }
        private fun release(tag: String, size: Long, digest: String, official: Boolean = false): Release {
            require(tag.matches(Regex("v[0-9]+[.][0-9]+[.][0-9]+")))
            require(size in 1..800000000L && digest.matches(Regex("sha256:[0-9a-f]{64}")))
            val url = if (official) "$STABLE_ROOT/download/$tag/$STABLE.apk" else "$ROOT/download/$tag/$FILE"
            return Release(tag,url,size,digest)
        }
        // Retire only a completed or superseded installation, not an interrupted one.
        fun cleanupInstalled(c: Context) {
            val settings = prefs(c)
            val raw = settings.getString("ready", null)
            val metadata = raw?.let { runCatching { JSONObject(it) }.getOrNull() }
            val cached = metadata?.let { runCatching { readRelease(it, cleanup = true) }.getOrNull() }
            // Cached releases before the version reset had no asset identity.
            if (cached != null && (metadata?.has("asset") != true || !newer(c, cached.tag))) {
                val apk = target(c, cached)
                if ((!apk.exists() || apk.delete()) && settings.getString("ready", null) == raw)
                    settings.edit().remove("ready").remove("offerInstall").apply()
            }
            val version = installed(c).versionCode
            folder(c).listFiles()?.forEach { file ->
                val old = Regex("installed-([0-9]+)[.]apk").matchEntire(file.name)
                    ?.groupValues?.get(1)?.toIntOrNull()
                if (old != null && old < version) file.delete()
            }
        }

        internal fun ready(c: Context): Release? {
            val raw = prefs(c).getString("ready", null) ?: return null
            val r = runCatching { if (JSONObject(raw).has("asset")) unpack(raw) else null }.getOrNull() ?: return null
            return r.takeIf { newer(c, it.tag) && target(c, it).length() == it.size }
        }
        private fun target(c: Context, r: Release) = File(folder(c), "update-" + r.digest.removePrefix("sha256:") + ".apk")

        private fun newer(c: Context, tag: String): Boolean {
            val current = installedVersion(c).split(".").map(String::toInt)
            val version = tag.drop(1).split(".").map { it.toIntOrNull() ?: return false }
            val first = version.indices.firstOrNull { version[it] != current[it] } ?: return false
            return version[first] > current[first]
        }
        private fun connection(url: String) = (URL(url).openConnection() as HttpsURLConnection).apply {
            connectTimeout=15000; readTimeout=45000
            setRequestProperty("User-Agent","Aqimu-Android")
        }
        private fun latest(c: Context, official: Boolean = false): Release? {
            val repo = if (official) STABLE_REPO else REPO
            val asset = if (official) "$STABLE.apk" else FILE
            val conn = connection("https://api.github.com/repos/$repo/releases/latest")
            val json = try {
                if (conn.responseCode != 200) throw httpFailure(conn.responseCode)
                JSONObject(conn.inputStream.bufferedReader().use { it.readText() })
            } finally { conn.disconnect() }
            val tag = json.getString("tag_name")
            require(tag.matches(Regex("v[0-9]+[.][0-9]+[.][0-9]+")))
            if (!official && !newer(c, tag)) return null
            val assets = json.getJSONArray("assets")
            val file = (0 until assets.length()).map { assets.getJSONObject(it) }.single { it.getString("name")==asset }
            val size = file.getLong("size")
            return release(tag,size,file.getString("digest"),official).copy(
                pages = pageHint(json.optString("body"), size)?.marker.orEmpty()
            )
        }
        // Never enter the beta installer or update preferences when sharing a stable release.
        private suspend fun stableApk(c: Context): File = stableLock.withLock {
            val r = checkNotNull(latest(c, official = true))
            val dir = File(folder(c), "official").apply { mkdirs() }
            val file = File(dir, r.digest.removePrefix("sha256:") + ".apk")
            if (!valid(c, file, r, official = true)) {
                val part = File(dir, file.nameWithoutExtension + ".part.apk")
                dir.listFiles()?.filter { it != part && it.name.endsWith(".part.apk") }?.forEach { it.delete() }
                receiveUpdate(part, r.size, { connection(r.url) }, {}, { _,_ -> })
                currentCoroutineContext().ensureActive()
                if (!valid(c, part, r, official = true)) {
                    part.delete()
                    error("Official package verification failed")
                }
                check(part.renameTo(file))
                dir.listFiles()?.filter { it != file && it.name.endsWith(".apk") }?.forEach { it.delete() }
            }
            file
        }
        private fun valid(c: Context, apk: File, r: Release, official: Boolean = false): Boolean {
            if (apk.length()!=r.size) return false
            val md = MessageDigest.getInstance("SHA-256")
            apk.inputStream().buffered().use { input ->
                val bytes = ByteArray(65536)
                while (true) {
                    val n = input.read(bytes)
                    if (n<0) break
                    md.update(bytes,0,n)
                }
            }
            if ("sha256:" + md.digest().joinToString("") { "%02x".format(it) } != r.digest) return false
            val info = c.packageManager.getPackageArchiveInfo(apk.path,PackageManager.GET_SIGNATURES) ?: return false
            val app = installed(c)
            val correctPackage = if (official) info.packageName == "org.aqimu.tilawa"
                else info.packageName == c.packageName && info.versionCode > app.versionCode
            return correctPackage &&
                "v"+info.versionName==r.tag && !info.signatures.isNullOrEmpty() && info.signatures.contentEquals(app.signatures)
        }
        internal suspend fun download(c: Context, r: Release, retry: (Int,String) -> Unit, progress: (Long) -> Unit) {
            val target = target(c, r)
            if (!valid(c, target, r)) {
                val temp = File(c.noBackupFilesDir, target.nameWithoutExtension + ".part.apk")
                c.noBackupFilesDir.listFiles()?.filter { it!=temp &&
                    it.name.matches(Regex("update-[0-9a-f]{64}[.]part[.]apk")) }?.forEach { it.delete() }
                val plan = pageHint(r.pages, r.size)
                var reuse = plan
                while (true) {
                    receiveUpdate(temp, r.size, { connection(r.url) }, progress, retry,
                        installed = reuse?.let { File(c.applicationInfo.sourceDir) }, hint = reuse)
                    currentCoroutineContext().ensureActive()
                    progress(r.size)
                    if (valid(c, temp, r)) break
                    if (!temp.delete()) throw UpdateProblem("تعذر تنظيف ملف التحديث.")
                    if (reuse == null) throw UpdateProblem("لم يطابق الملف بصمة الإصدار أو توقيع التطبيق. أعد التنزيل.")
                    // A wrong hint must never bypass verification or block a full download.
                    reuse = null
                }
                currentCoroutineContext().ensureActive()
                if (!temp.renameTo(target)) throw UpdateProblem("تعذر حفظ التحديث بعد التحقق. أعد المحاولة.")
            }
            prefs(c).edit().putString("ready", r.pack()).putBoolean("offerInstall", true).apply()
            folder(c).listFiles()?.filter { it != target && it.name.matches(Regex("update-[0-9a-f]{64}[.]apk")) }
                ?.forEach { it.delete() }
        }

        fun pendingInstall(c: Context) = prefs(c).getBoolean("offerInstall", false) && ready(c) != null

        fun resumeAfterPermission(c: Context) {
            if (c.packageManager.canRequestPackageInstalls() && ready(c) != null)
                prefs(c).edit().putBoolean("offerInstall", true).apply()
        }

        private suspend fun install(a: Activity, say: (String) -> Unit) {
            val r = ready(a) ?: error("No update")
            say("جارٍ التحقق من توقيع التحديث…")
            val file = target(a, r)
            if (!withContext(Dispatchers.IO) { valid(a, file, r) }) {
                if (ready(a) == r) prefs(a).edit().remove("ready").remove("offerInstall").apply()
                say("لم يجتز الملف التحقق. أعد تنزيل التحديث.")
                return
            }
            if (ready(a) != r) return
            if (a !is MainActivity || !a.canOfferUpdate()) {
                return
            }
            // Consume before starting either system screen. Cancelling must never reopen it.
            prefs(a).edit().remove("offerInstall").apply()
            UpdateTransfer.dismissResult(a)
            if (!a.packageManager.canRequestPackageInstalls()) {
                say("اسمح بالتثبيت من هذا التطبيق ثم ارجع للمتابعة.")
                a.startActivityForResult(Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    android.net.Uri.parse("package:"+a.packageName)), UpdateTransfer.INSTALL_PERMISSION)
            } else a.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri(a,file),MIME)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
        }
    }
}
