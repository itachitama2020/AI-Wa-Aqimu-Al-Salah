package org.aqimu.tilawa

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.content.Context
import com.google.android.gms.tasks.Tasks
import java.util.concurrent.TimeUnit
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.Scope
import kotlinx.coroutines.*
import org.json.JSONObject
import java.io.InputStream
import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID

private const val BACKUP_NAME = "ai-aqimu-al-salah-backup.json"
private const val DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.appdata"
private const val DRIVE_BASE = "https://www.googleapis.com"
private const val CONSENT = 22

internal class Backups(
    private val activity: Activity,
    private val ui: CoroutineScope,
    private val report: (Int, String) -> Unit,
    private val restored: (String, () -> Unit) -> Unit,
    private val currentVisit: () -> PanelOwner.Visit,
    savedState: Bundle? = null,
    private val changed: () -> Unit = {}
) {
    private val preferences = activity.getSharedPreferences("reader", Activity.MODE_PRIVATE)
    private val readerFile = File(activity.filesDir, "reader.json")
    private var busy = false
    @Volatile private var restoring = false
    private var cloudAction = savedState?.getString("backup.cloudConsent")
        ?.takeIf { it == "upload" || it == "download" || it == "auto" }
    private var awaitingConsent = cloudAction != null
    private var origin: PanelOwner.Visit? = null
    private var dialog: AlertDialog? = null
    private fun ownsPanel() = !activity.isFinishing && !activity.isDestroyed && origin?.invoke() == true
    fun dismissStaleDialog() {
        if (!ownsPanel()) dialog?.dismiss()
    }
    private fun message(text: String) {
        val visit = origin ?: return
        if (ownsPanel()) report(visit.revision, text)
    }
    private fun abandonConsent() {
        awaitingConsent = false
        cloudAction = null
        finishTransfer()
    }
    val inProgress: Boolean get() = busy || cloudAction != null
    private val archive = readerArchive(activity)

    fun saveState(outState: Bundle) {
        if (awaitingConsent) outState.putString("backup.cloudConsent", cloudAction)
    }

    fun read(): String = synchronized(storageLock) { readStored() }

    private fun readStored(): String {
        if (!readerFile.exists()) return preferences.getString("data", "{}") ?: "{}"
        return readerFile.inputStream().use(::readLimited).toString(Charsets.UTF_8)
    }

    fun save(value: String): Boolean = synchronized(storageLock) {
        if (restoring) return@synchronized false
        runCatching { write(archive.sanitize(value).toString()) }.isSuccess
    }

    private fun write(value: String) {
        val temporary = File.createTempFile("reader-", ".tmp", activity.filesDir)
        try {
            temporary.outputStream().use {
                it.write(value.toByteArray())
                it.fd.sync()
            }
            Files.move(temporary.toPath(), readerFile.toPath(),
                StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
            readerRevision = Any()
            // The legacy fallback can contain full error transcripts. Only retire
            // that key once the replacement state is durable.
            if (preferences.contains("data")) preferences.edit().remove("data").apply()
        } finally {
            temporary.delete()
        }
    }

    private fun snapshot(auto: Boolean): CloudSnapshot = CloudSnapshot(
        read(), ReaderJobs.updateMode(activity), if (auto) "auto" else ReaderJobs.backupMode(activity)
    )

    fun run(action: String, visit: PanelOwner.Visit) {
        if (!visit() && action != "manual") return
        if (inProgress) {
            if (visit()) report(visit.revision, "انتظر حتى تكتمل العملية الحالية.")
            changed()
            return
        }
        when (action) {
            "manual" -> {
                ReaderJobs.manualBackup(activity)
                changed()
            }
            "upload", "download", "auto" -> {
                origin = visit
                cloudAction = action
                val scope = Scope(DRIVE_SCOPE)
                val request = AuthorizationRequest.builder()
                    .setRequestedScopes(listOf(scope))
                    .setPrompt(AuthorizationRequest.Prompt.SELECT_ACCOUNT).build()
                runCatching {
                    Identity.getAuthorizationClient(activity).authorize(request)
                        .addOnSuccessListener(::authorize)
                        .addOnFailureListener { authFailed() }
                }.onFailure { authFailed() }
            }
        }
    }

    fun result(code: Int, result: Int, data: Intent?) {
        if (code != CONSENT || cloudAction == null || !awaitingConsent) return
        // Only restored system consent has no originating in-memory visit.
        if (origin == null) origin = currentVisit()
        awaitingConsent = false
        if (result != Activity.RESULT_OK || !ownsPanel()) return abandonConsent()
        runCatching { Identity.getAuthorizationClient(activity).getAuthorizationResultFromIntent(data) }
            .onSuccess(::authorize).onFailure { authFailed() }
    }

    private fun authorize(result: AuthorizationResult) {
        if (!ownsPanel()) return abandonConsent()
        val action = cloudAction ?: return
        val pending = result.pendingIntent
        if (pending != null) {
            if (!activity.hasWindowFocus()) return abandonConsent()
            awaitingConsent = true
            runCatching { activity.startIntentSenderForResult(pending.intentSender, CONSENT, null, 0, 0, 0) }
                .onFailure { authFailed() }
            return
        }
        cloudAction = null
        val drive = result.drive() ?: return authFailed()
        if (action == "download") chooseDriveSnapshot(drive)
        else transfer {
            synchronized(uploadLock) {
                val owner = drive.owner()
                val data = snapshot(action == "auto")
                drive.upload(data.pack(archive))
                ReaderJobs.cloudSaved(activity, owner, data.fingerprint, switchingAccount = action == "auto")
                if (action == "auto") ReaderJobs.enableCloud(activity, owner)
            }
            null
        }
    }

    private fun chooseDriveSnapshot(drive: PrivateDrive) {
        if (busy) return
        busy = true
        ui.launch {
            var showing = false
            try {
                val snapshots = withContext(Dispatchers.IO) { drive.snapshots() }
                if (!ownsPanel() || !activity.hasWindowFocus()) return@launch
                if (snapshots.isEmpty()) {
                    message("لا توجد نسخة لهذا التطبيق على Drive.")
                    return@launch
                }
                var chosen: DriveSnapshot? = null
                val labels = snapshots.mapIndexed { index, snapshot ->
                    val date = snapshot.displayDate()
                    if (index == 0) "أحدث نسخة · $date" else "نسخة " + (index + 1) + " · $date"
                }.toTypedArray()
                val dialog = AlertDialog.Builder(activity)
                    .setTitle("اختر من آخر ٢٠ نسخة على Drive")
                    .setItems(labels) { _, index -> chosen = snapshots[index] }
                    .setNegativeButton("إلغاء", null)
                    .create()
                dialog.setOnDismissListener {
                    this@Backups.dialog = null
                    busy = false
                    chosen?.takeIf { ownsPanel() }?.let { snapshot ->
                        transfer {
                            val sourceOwner = if (ReaderJobs.cloudOwner(activity) == null) null else drive.owner()
                            RestoreCandidate(archive.unpack(drive.download(snapshot.id)), sourceOwner)
                        }
                    } ?: changed()
                }
                if (!ownsPanel()) return@launch
                dialog.show()
                this@Backups.dialog = dialog
                showing = true
            } catch (failure: Exception) {
                if (failure is CancellationException) throw failure
                val error = "تعذر جلب نسخ Drive. تحقق من الاتصال والصلاحية."
                ReaderJobs.cloudError(activity, error)
                message(error)
            } finally {
                if (!showing) finishTransfer()
            }
        }
    }

    private fun authFailed() {
        if (!ownsPanel()) return abandonConsent()
        awaitingConsent = false
        cloudAction = null
        val error = "تعذر تفويض Google Drive. تحقق من الحساب وصلاحية التطبيق."
        ReaderJobs.cloudError(activity, error)
        changed()
        message(error)
    }

    private data class RestoreCandidate(val data: JSONObject, val owner: String?)

    private fun transfer(action: () -> RestoreCandidate?) {
        if (busy) return
        busy = true
        ui.launch {
            var awaitingChoice = false
            try {
                val value = withContext(Dispatchers.IO) { action() }
                if (value == null) {
                    message("تم حفظ النسخة الاحتياطية.")
                } else if (ownsPanel() && activity.hasWindowFocus()) {
                    confirmRestore(value)
                    awaitingChoice = true
                }
            } catch (failure: Exception) {
                if (failure is CancellationException) throw failure
                val error = when (failure.message) {
                    "schedule" -> "تم الحفظ على Drive وتعذّر تفعيل النسخ التلقائي."
                    "no-backup" -> "لا توجد نسخة لهذا التطبيق على Drive."
                    "empty-backup" -> "لا يحتوي الملف على بيانات قراءة قابلة للاستعادة."
                    else -> "تعذر إتمام النسخ أو الاستعادة. تحقق من الصلاحية والاتصال وصيغة الملف."
                }
                ReaderJobs.cloudError(activity, error)
                message(error)
            } finally {
                if (!awaitingChoice) finishTransfer()
            }
        }
    }

    private fun confirmRestore(imported: RestoreCandidate) {
        var confirmed = false
        val dialog = AlertDialog.Builder(activity)
            .setTitle("استعادة النسخة")
            .setMessage("ستُستبدل الإعدادات وبيانات القراءة الموجودة في الملف بما فيها وضع التحديث. تبقى الحقول الغائبة كما هي. لن يُفعّل النسخ التلقائي من ملف، وسيتوقف إذا كان حساب الاستعادة مختلفًا عن حساب النسخ.")
            .setNegativeButton("إلغاء", null)
            .setPositiveButton("استعادة") { _, _ ->
                if (ownsPanel()) {
                    confirmed = true
                    restore(imported)
                }
            }.create()
        dialog.setOnDismissListener {
            this@Backups.dialog = null
            if (!confirmed) finishTransfer()
        }
        dialog.show()
        this.dialog = dialog
    }

    private fun restore(candidate: RestoreCandidate) {
        restoring = true
        ui.launch {
            val value = try {
                withContext(Dispatchers.IO) {
                    val imported = candidate.data
                    val update = imported.remove("updateMode") as? String
                    val backup = imported.remove("backupMode") as? String
                    // Serialize with all uploads. A scheduled task must never see restored
                    // data while it can still submit that data to a different Drive account.
                    val merged = synchronized(uploadLock) {
                        val data = synchronized(storageLock) {
                            val result = archive.merge(archive.sanitize(readStored(), strict = false), imported)
                            if (SchedulePolicy.pauseAfterRestore(ReaderJobs.cloudOwner(activity), candidate.owner, backup))
                                ReaderJobs.manualBackup(activity, persistBeforeRestore = true)
                            write(result)
                            result
                        }
                        ReaderJobs.clearCloudError(activity)
                        data
                    }
                    runCatching { ReaderJobs.restoreUpdateMode(activity, update) }.onFailure {
                        ReaderJobs.cloudError(activity, "استُعيدت بيانات القراءة وتعذّرت جدولة الخدمات. راجع الإعدادات.")
                    }
                    merged
                }
            } catch (failure: Exception) {
                finishRestore()
                if (failure is CancellationException) throw failure
                message("تعذر حفظ النسخة المستعادة. أُبقيت بيانات القراءة الحالية.")
                return@launch
            }
            try {
                restored(value, ::finishRestore)
            } catch (failure: RuntimeException) {
                finishRestore()
                message("حُفظت النسخة المستعادة. أعد فتح التطبيق لعرضها.")
            }
        }
    }

    private fun finishRestore() {
        restoring = false
        finishTransfer()
    }

    private fun finishTransfer() {
        busy = false
        if (!activity.isFinishing && !activity.isDestroyed) changed()
    }

    private companion object {
        val storageLock = Any()
    }
}

private fun readerArchive(context: Context): ReaderBackup {
    val counts by lazy {
        context.assets.open("verse-counts.txt").bufferedReader().use { input ->
            input.readText().split(',').map(String::toInt)
        }
    }
    return ReaderBackup { key ->
        val chapter = key.substringBefore(':').toIntOrNull()
        val verse = key.substringAfter(':', "").toIntOrNull()
        chapter != null && verse != null && chapter in 1..counts.size &&
            verse in 1..counts[chapter - 1] && key == "$chapter:$verse"
    }
}

private fun AuthorizationResult.drive(): PrivateDrive? {
    val token = accessToken ?: return null
    if (token.isBlank() || grantedScopes.none {
        it == DRIVE_SCOPE || it == "https://www.googleapis.com/auth/drive.appfolder"
    }) return null
    return PrivateDrive(token)
}

private val uploadLock = Any()
// Every reader.json replacement (including restore) changes this identity.
// Never retain the reader text or rely on clock/file timestamps for freshness.
@Volatile private var readerRevision = Any()
private class CheckedRevision(val revision: Any, val update: String, val fingerprint: String)
private var checkedRevision: CheckedRevision? = null // uploadLock only

private class CloudSnapshot(val reader: String, val update: String, val backup: String) {
    val fingerprint = SchedulePolicy.fingerprint(reader, update, backup)
    fun pack(archive: ReaderBackup): ByteArray {
        val state = archive.sanitize(reader, strict = false)
        require(state.length() > 0) { "empty-backup" }
        return archive.pack(state.put("updateMode", update).put("backupMode", backup))
    }
}

// Called only on the job's IO dispatcher. Check for changes before any Google requests.
internal suspend fun uploadScheduled(context: Context, owner: String) {
    val task = currentCoroutineContext()
    synchronized(uploadLock) {
        task.ensureActive()
        if (owner != ReaderJobs.cloudOwner(context)) return
        val revision = readerRevision
        val update = ReaderJobs.updateMode(context)
        val checked = checkedRevision
        if (checked != null && checked.revision === revision && checked.update == update &&
            ReaderJobs.alreadySaved(context, owner, checked.fingerprint)) return
        val file = File(context.filesDir, "reader.json")
        val raw = if (file.exists()) file.inputStream().use(::readLimited).toString(Charsets.UTF_8)
            else context.getSharedPreferences("reader", 0).getString("data", null) ?: return
        val data = CloudSnapshot(raw, update, "auto")
        checkedRevision = CheckedRevision(revision, update, data.fingerprint)
        if (ReaderJobs.alreadySaved(context, owner, data.fingerprint)) return
        val request = AuthorizationRequest.builder().setRequestedScopes(listOf(Scope(DRIVE_SCOPE))).build()
        val auth = Identity.getAuthorizationClient(context).authorize(request)
        val drive = Tasks.await(auth, 45, TimeUnit.SECONDS).drive() ?: error("consent")
        if (drive.owner() != owner) error("consent")
        val bytes = data.pack(readerArchive(context))
        task.ensureActive()
        if (owner != ReaderJobs.cloudOwner(context)) return
        drive.upload(bytes)
        ReaderJobs.cloudSaved(context, owner, data.fingerprint)
    }
}

private fun readLimited(input: InputStream): ByteArray {
    val output = java.io.ByteArrayOutputStream()
    val buffer = ByteArray(8192)
    while (true) {
        val count = input.read(buffer)
        if (count < 0) break
        require(output.size() + count <= MAX_BACKUP)
        output.write(buffer, 0, count)
    }
    return output.toByteArray()
}

private data class DriveSnapshot(val id: String, val createdAt: String) {
    fun displayDate(): String = runCatching {
        DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM)
            .withZone(ZoneId.systemDefault()).format(Instant.parse(createdAt))
    }.getOrDefault("تاريخ غير متاح")
}

private class PrivateDrive(private val token: String) {
    fun owner(): String {
        val data = request("GET", "/drive/v3/about?fields=user%28permissionId%29")
        return JSONObject(data.toString(Charsets.UTF_8)).getJSONObject("user")
            .getString("permissionId").also { require(it.isNotBlank() && it != "null") }
    }

    fun snapshots(): List<DriveSnapshot> {
        val q = Uri.encode("name = '$BACKUP_NAME' and trashed = false")
        val fields = Uri.encode("files(id,createdTime)")
        val json = request("GET", "/drive/v3/files?spaces=appDataFolder&q=$q&orderBy=createdTime%20desc&pageSize=20&fields=$fields")
        val files = JSONObject(json.toString(Charsets.UTF_8)).getJSONArray("files")
        return (0 until files.length()).map { index ->
            val entry = files.getJSONObject(index)
            DriveSnapshot(entry.getString("id"), entry.optString("createdTime"))
        }
    }
    private fun file(id: String): String {
        require(id.matches(Regex("[A-Za-z0-9_-]{1,256}")))
        return "/drive/v3/files/$id"
    }
    fun download(id: String): ByteArray = request("GET", file(id) + "?alt=media")
    fun upload(bytes: ByteArray) {
        val boundary = "backup-" + UUID.randomUUID()
        val meta = JSONObject().put("name", BACKUP_NAME).put("parents", org.json.JSONArray(listOf("appDataFolder")))
            .put("mimeType", "application/json").toString()
        val first = "--$boundary\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n$meta\r\n--$boundary\r\nContent-Type: application/json\r\n\r\n"
        val receipt = request("POST", "/upload/drive/v3/files?uploadType=multipart&fields=id", "multipart/related; boundary=$boundary",
            first.toByteArray() + bytes + "\r\n--$boundary--\r\n".toByteArray())
        file(JSONObject(receipt.toString(Charsets.UTF_8)).getString("id"))
    }

    private fun request(method: String, path: String, type: String? = null, body: ByteArray? = null): ByteArray {
        val connection = URL(DRIVE_BASE + path).openConnection() as HttpURLConnection
        connection.requestMethod = method
        connection.connectTimeout = 15000
        connection.readTimeout = 20000
        connection.instanceFollowRedirects = false
        connection.setRequestProperty("Authorization", "Bearer $token")
        try {
            if (body != null) {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", type)
                connection.setFixedLengthStreamingMode(body.size)
                connection.outputStream.use { it.write(body) }
            }
            check(connection.responseCode in 200..299)
            return connection.inputStream.use(::readLimited)
        } finally { connection.disconnect() }
    }
}
