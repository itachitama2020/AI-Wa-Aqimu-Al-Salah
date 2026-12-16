package org.aqimu.tilawa

import android.app.*
import android.app.job.*
import android.content.*
import android.content.pm.PackageManager
import android.os.Build
import android.util.AtomicFile
import androidx.core.content.FileProvider
import kotlinx.coroutines.*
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
            val outcome = runCatching {
                withContext(Dispatchers.IO) {
                    val settings = prefs(this@ReaderJobs)
                    if (params.jobId == BACKUP) {
                        if (settings.getString("backup","manual") != "auto") return@withContext
                        val file = File(filesDir,"reader.json")
                        if (!file.isFile) return@withContext
                        val archive = ReaderBackup { it.matches(Regex("[0-9]{1,3}:[0-9]{1,3}")) }
                        snapshot(this@ReaderJobs, archive.pack(archive.sanitize(file.readText())))
                        success(this@ReaderJobs)
                    } else {
                        val mode = settings.getString("update","manual")
                        if (mode == "manual") return@withContext
                        val release = latest(this@ReaderJobs) ?: return@withContext
                        ensureActive()
                        if (mode == "auto") UpdateTransfer.run(this@ReaderJobs, release)
                        else UpdateTransfer.available(this@ReaderJobs, release.tag)
                    }
                }
            }
            ensureActive()
            tasks.remove(params.jobId)
            jobFinished(params, outcome.isFailure)
        }
        return true
    }
    override fun onStopJob(params: JobParameters): Boolean {
        tasks.remove(params.jobId)?.cancel()
        return true
    }
    override fun onDestroy() { scope.cancel(); super.onDestroy() }

    companion object {
        private const val BACKUP = 811
        private const val UPDATE = 812
        private const val REPO = "itachitama2020/AI-Wa-Aqimu-Al-Salah"
        private const val FILE = "AI-Wa-Aqimu-Al-Salah.apk"
        private const val MIME = "application/vnd.android.package-archive"
        private const val ROOT = "https://github.com/$REPO/releases"
        private fun prefs(c: Context) = c.getSharedPreferences("services",0)
        private fun installed(c: Context) = c.packageManager.getPackageInfo(c.packageName,PackageManager.GET_SIGNATURES)
        fun options(c: Context): String = JSONObject(prefs(c).all).put("version",installed(c).versionName).toString()
        fun success(c: Context): Long = System.currentTimeMillis().also { prefs(c).edit().putLong("last",it).apply() }
        fun local(c: Context) = File(c.filesDir,"snapshot.json")
        @Synchronized fun snapshot(c: Context, bytes: ByteArray) {
            val file = AtomicFile(local(c))
            val output = file.startWrite()
            try {
                output.write(bytes)
                output.fd.sync()
                file.finishWrite(output)
            } catch (e: Exception) {
                file.failWrite(output)
                throw e
            }
            check(file.readFully().contentEquals(bytes))
        }

        fun schedule(c: Context, changed: String = "") {
            val scheduler = c.getSystemService(JobScheduler::class.java)
            for ((key,id) in listOf("backup" to BACKUP,"update" to UPDATE)) {
                val mode = prefs(c).getString(key,"manual")
                if (mode == "manual") {
                    scheduler.cancel(id)
                    continue
                }
                if (changed != key && scheduler.getPendingJob(id) != null) continue
                val job = JobInfo.Builder(id,ComponentName(c,ReaderJobs::class.java))
                    .setPeriodic(86400000L).setPersisted(true)
                if (id == UPDATE) job.setRequiredNetworkType(if (mode=="auto")
                    JobInfo.NETWORK_TYPE_UNMETERED else JobInfo.NETWORK_TYPE_ANY)
                check(scheduler.schedule(job.build()) == JobScheduler.RESULT_SUCCESS)
            }
        }
        private fun folder(c: Context) = File(c.cacheDir,"application").apply { mkdirs() }
        private fun uri(c: Context,file: File) = FileProvider.getUriForFile(c,c.packageName+".backup",file)

        fun action(a: Activity, key: String, value: String, scope: CoroutineScope, say: (String)->Unit): Job =
            scope.launch {
                try {
                    when(key) {
                        "audioNotice" -> prefs(a).edit().putBoolean("audioNotice",true).apply()
                        "backup","update" -> {
                            require(value=="manual" || value=="auto" || (key=="update" && value=="notify"))
                            prefs(a).edit().putString(key,value).apply()
                            schedule(a,key)
                            if (key=="update" && value!="manual" && Build.VERSION.SDK_INT>=33 &&
                                a.checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED)
                                a.requestPermissions(arrayOf("android.permission.POST_NOTIFICATIONS"),78)
                            say("تم حفظ الخيار.")
                        }
                        "link","apk" -> {
                            val share = Intent(Intent.ACTION_SEND)
                            if (key=="link") share.setType("text/plain").putExtra(Intent.EXTRA_TEXT,"$ROOT/latest/download/$FILE")
                            else {
                                say("جارٍ تجهيز ملف التطبيق…")
                                val apk = withContext(Dispatchers.IO) {
                                    val target = File(folder(a), "installed-" + installed(a).versionCode + ".apk")
                                    val source = File(a.applicationInfo.sourceDir)
                                    if (target.length()!=source.length()) source.copyTo(target,true)
                                    target
                                }
                                share.setType(MIME).putExtra(Intent.EXTRA_STREAM,uri(a,apk)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                            }
                            a.startActivity(Intent.createChooser(share,"مشاركة التطبيق"))
                        }
                        "install" -> install(a, say)
                        "notifications" -> a.startActivity(Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                            .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, a.packageName))
                        "check" -> {
                            if (UpdateTransfer.busy) { say("التنزيل مستمر في الخلفية."); return@launch }
                            say("جارٍ التحقق من الإصدار…")
                            val release = withContext(Dispatchers.IO) { latest(a) }
                            if (UpdateTransfer.busy) return@launch
                            if (release==null) { say("لا يتوفر إصدار أحدث."); return@launch }
                            if (a.isFinishing || a.isDestroyed || !a.hasWindowFocus()) return@launch
                            if (ready(a) == release) { say("التحديث جاهز للتثبيت."); return@launch }
                            AlertDialog.Builder(a).setTitle("تحديث " + release.tag)
                                .setMessage("تنزيل التحديث في الخلفية؟ الحجم " + release.size/1000000 + " ميغابايت.")
                                .setPositiveButton("تنزيل") { _,_ ->
                                    if (UpdateTransfer.busy) return@setPositiveButton
                                    try {
                                        a.startForegroundService(Intent(a,UpdateService::class.java)
                                            .putExtra("release",release.pack()))
                                        if (Build.VERSION.SDK_INT >= 33 &&
                                            a.checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED)
                                            a.requestPermissions(arrayOf("android.permission.POST_NOTIFICATIONS"),78)
                                    } catch (_: Exception) {
                                        say("تعذر بدء التنزيل. حاول مجددًا من شاشة التحديثات.")
                                    }
                                }
                                .setNegativeButton("إلغاء",null).show()
                        }
                    }
                } catch (e: Exception) {
                    if (e is CancellationException) throw e
                    say("تعذر إتمام العملية. تحقق من الاتصال والمساحة المتاحة.")
                }
            }
        internal fun unpack(raw: String): Release {
            val json = JSONObject(raw)
            return release(json.getString("tag"), json.getLong("size"), json.getString("digest"))
        }
        private fun release(tag: String, size: Long, digest: String): Release {
            require(tag.matches(Regex("v[0-9]+[.][0-9]+[.][0-9]+")))
            require(size in 1..800000000L && digest.matches(Regex("sha256:[0-9a-f]{64}")))
            return Release(tag,"$ROOT/download/$tag/$FILE",size,digest)
        }
        // Retire only a completed or superseded installation, not an interrupted one.
        fun cleanupInstalled(c: Context) {
            val settings = prefs(c)
            val raw = settings.getString("ready", null)
            val cached = raw?.let { runCatching { unpack(it) }.getOrNull() }
            if (cached != null && !newer(c, cached.tag)) {
                val apk = target(c, cached)
                if ((!apk.exists() || apk.delete()) && settings.getString("ready", null) == raw)
                    settings.edit().remove("ready").apply()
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
            val r = runCatching { unpack(raw) }.getOrNull() ?: return null
            return r.takeIf { newer(c, it.tag) && target(c, it).length() == it.size }
        }
        private fun target(c: Context, r: Release) = File(folder(c), "update-" + r.digest.removePrefix("sha256:") + ".apk")

        private fun newer(c: Context, tag: String): Boolean {
            val current = installed(c).versionName!!.split(".").map(String::toInt)
            val version = tag.drop(1).split(".").map { it.toIntOrNull() ?: return false }
            val first = version.indices.firstOrNull { version[it] != current[it] } ?: return false
            return version[first] > current[first]
        }
        private fun connection(url: String) = (URL(url).openConnection() as HttpsURLConnection).apply {
            connectTimeout=15000; readTimeout=45000
            setRequestProperty("User-Agent","Aqimu-Android")
        }
        private fun latest(c: Context): Release? {
            val conn = connection("https://api.github.com/repos/$REPO/releases/latest")
            val json = try {
                if (conn.responseCode==404) return null
                JSONObject(conn.inputStream.bufferedReader().use { it.readText() })
            } finally { conn.disconnect() }
            val tag = json.getString("tag_name")
            require(tag.matches(Regex("v[0-9]+[.][0-9]+[.][0-9]+")))
            if (!newer(c, tag)) return null
            val assets = json.getJSONArray("assets")
            val file = (0 until assets.length()).map { assets.getJSONObject(it) }.single { it.getString("name")==FILE }
            val size = file.getLong("size")
            return release(tag,size,file.getString("digest"))
        }
        private fun valid(c: Context, apk: File, r: Release): Boolean {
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
            return info.packageName==c.packageName && info.versionCode>app.versionCode &&
                "v"+info.versionName==r.tag && !info.signatures.isNullOrEmpty() && info.signatures.contentEquals(app.signatures)
        }
        internal suspend fun download(c: Context, r: Release, progress: (Long) -> Unit) {
            val target = target(c, r)
            if (!valid(c, target, r)) {
                val temp = File(folder(c), "download.part")
                val conn = connection(r.url)
                try {
                    conn.inputStream.use { input ->
                        temp.outputStream().use { out ->
                            val buf = ByteArray(65536)
                            var total = 0L
                            while (true) {
                                currentCoroutineContext().ensureActive()
                                val n = input.read(buf)
                                currentCoroutineContext().ensureActive()
                                if (n < 0) break
                                total += n
                                check(total <= r.size)
                                out.write(buf, 0, n)
                                progress(total)
                            }
                        }
                    }
                    currentCoroutineContext().ensureActive()
                    check(valid(c, temp, r))
                    currentCoroutineContext().ensureActive()
                    check(temp.renameTo(target))
                } finally { conn.disconnect(); temp.delete() }
            }
            prefs(c).edit().putString("ready", r.pack()).apply()
            folder(c).listFiles()?.filter { it != target && it.name.matches(Regex("update-[0-9a-f]{64}[.]apk")) }
                ?.forEach { it.delete() }
        }

        private suspend fun install(a: Activity, say: (String) -> Unit) {
            val r = ready(a) ?: error("No update")
            say("جارٍ التحقق من توقيع التحديث…")
            val file = target(a, r)
            if (!withContext(Dispatchers.IO) { valid(a, file, r) }) {
                if (ready(a) == r) prefs(a).edit().remove("ready").apply()
                say("لم يجتز الملف التحقق. أعد تنزيل التحديث.")
                return
            }
            if (a.isFinishing || a.isDestroyed || !a.hasWindowFocus()) return
            if (!a.packageManager.canRequestPackageInstalls()) {
                say("اسمح بالتثبيت ثم اضغط على تثبيت التحديث مجددًا.")
                a.startActivity(Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    android.net.Uri.parse("package:"+a.packageName)))
            } else a.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri(a,file),MIME)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
        }
    }
}
