package org.aqimu.tilawa

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.core.content.FileProvider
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
private const val EXPORT = 20
private const val IMPORT = 21
private const val CONSENT = 22

class Backups(
    private val activity: Activity,
    private val ui: CoroutineScope,
    private val message: (String) -> Unit,
    private val restored: (String, () -> Unit) -> Unit,
    savedState: Bundle? = null,
    private val onSaved: (Long) -> Unit = {}
) {
    private val preferences = activity.getSharedPreferences("reader", Activity.MODE_PRIVATE)
    private val readerFile = File(activity.filesDir, "reader.json")
    private var busy = false
    @Volatile private var restoring = false
    private var cloudAction = savedState?.getString("backup.cloudConsent")
        ?.takeIf { it == "upload" || it == "download" }
    private var awaitingConsent = cloudAction != null
    private var picker = savedState?.getInt("backup.picker")
        ?.takeIf { it == EXPORT || it == IMPORT }
    val inProgress: Boolean get() = busy || picker != null || cloudAction != null
    private val verses by lazy {
        val source = activity.assets.open("quran.js").bufferedReader().use { it.readText() }
        JSONObject(source.trim().removePrefix("const Quran = ").removeSuffix(";"))
            .getJSONObject("verses").keys().asSequence().toSet()
    }
    private val archive = ReaderBackup { it in verses }

    fun saveState(outState: Bundle) {
        if (awaitingConsent) outState.putString("backup.cloudConsent", cloudAction)
        picker?.let { outState.putInt("backup.picker", it) }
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
        } finally {
            temporary.delete()
        }
    }

    private fun pack(): ByteArray = archive.pack(archive.sanitize(read(), strict = false))

    fun run(action: String) {
        if (inProgress) return
        when (action) {
            "local" -> transfer { archive.unpack(ReaderJobs.local(activity).readBytes()) }
            "save" -> transfer { ReaderJobs.snapshot(activity, pack()); null }
            "export" -> launchPicker(Intent.ACTION_CREATE_DOCUMENT, EXPORT)
            "import" -> launchPicker(Intent.ACTION_OPEN_DOCUMENT, IMPORT)
            "share" -> share()
            "upload", "download" -> {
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

    private fun share() {
        busy = true
        ui.launch {
            try {
                val file = withContext(Dispatchers.IO) {
                    val parent = File(activity.cacheDir, "share-backup").apply { mkdirs() }
                    val folder = File(parent, UUID.randomUUID().toString()).apply { check(mkdir()) }
                    File(folder, BACKUP_NAME).apply { writeBytes(pack()) }
                }
                val uri = FileProvider.getUriForFile(activity, activity.packageName + ".backup", file)
                val send = Intent(Intent.ACTION_SEND).setType("application/json")
                    .putExtra(Intent.EXTRA_SUBJECT, "نسخة احتياطية · AI وَأَقِيمُوا الصَّلَاةَ")
                    .putExtra(Intent.EXTRA_STREAM, uri)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                activity.startActivity(Intent.createChooser(send, "إرسال ملف النسخة"))
            } catch (failure: Exception) {
                if (failure is CancellationException) throw failure
                message("تعذر مشاركة النسخة الاحتياطية.")
            } finally { busy = false }
        }
    }

    private fun launchPicker(action: String, code: Int) {
        val intent = Intent(action).addCategory(Intent.CATEGORY_OPENABLE)
        intent.type = if (code == IMPORT) "*/*" else "application/json"
        if (code == EXPORT) intent.putExtra(Intent.EXTRA_TITLE, BACKUP_NAME)
        picker = code
        runCatching { activity.startActivityForResult(intent, code) }.onFailure {
            picker = null
            message("تعذر فتح منتقي الملفات.")
        }
    }

    fun result(code: Int, result: Int, data: Intent?) {
        if (code == CONSENT) {
            if (cloudAction == null) return
            awaitingConsent = false
            if (result != Activity.RESULT_OK) { cloudAction = null; return }
            runCatching { Identity.getAuthorizationClient(activity).getAuthorizationResultFromIntent(data) }
                .onSuccess(::authorize).onFailure { authFailed() }
            return
        }
        if (code != EXPORT && code != IMPORT) return
        picker = null
        if (result != Activity.RESULT_OK) return
        val uri = data?.data ?: return
        when (code) {
            EXPORT -> transfer {
                val bytes = pack()
                activity.contentResolver.openOutputStream(uri, "wt")!!.use { it.write(bytes) }
                null
            }
            IMPORT -> transfer {
                activity.contentResolver.openInputStream(uri)!!.use { archive.unpack(readLimited(it)) }
            }
        }
    }

    private fun authorize(result: AuthorizationResult) {
        val action = cloudAction ?: return
        val pending = result.pendingIntent
        if (pending != null) {
            awaitingConsent = true
            runCatching { activity.startIntentSenderForResult(pending.intentSender, CONSENT, null, 0, 0, 0) }
                .onFailure { authFailed() }
            return
        }
        cloudAction = null
        val token = result.accessToken
        if (token.isNullOrEmpty() || result.grantedScopes.none {
            it == DRIVE_SCOPE || it == "https://www.googleapis.com/auth/drive.appfolder"
        }) { authFailed(); return }
        val drive = PrivateDrive(token)
        if (action == "upload") transfer {
            drive.upload(pack())
            null
        } else chooseDriveSnapshot(drive)
    }

    private fun chooseDriveSnapshot(drive: PrivateDrive) {
        if (busy) return
        busy = true
        ui.launch {
            var showing = false
            try {
                val snapshots = withContext(Dispatchers.IO) { drive.snapshots() }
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
                    busy = false
                    chosen?.let { snapshot -> transfer { archive.unpack(drive.download(snapshot.id)) } }
                }
                dialog.show()
                showing = true
            } catch (failure: Exception) {
                if (failure is CancellationException) throw failure
                message("تعذر جلب نسخ Drive. تحقق من الاتصال والصلاحية.")
            } finally {
                if (!showing) busy = false
            }
        }
    }

    private fun authFailed() {
        awaitingConsent = false
        cloudAction = null
        message("تعذر تفويض Google. إذا لم يُربط توقيع هذه النسخة مع Google، استخدم حفظ ملف النسخة واختر Drive.")
    }

    private fun transfer(action: () -> JSONObject?) {
        if (busy) return
        busy = true
        ui.launch {
            var awaitingChoice = false
            try {
                val value = withContext(Dispatchers.IO) { action() }
                if (value == null) {
                    onSaved(ReaderJobs.success(activity))
                    message("تم حفظ النسخة الاحتياطية.")
                } else {
                    confirmRestore(value)
                    awaitingChoice = true
                }
            } catch (failure: Exception) {
                if (failure is CancellationException) throw failure
                message(when (failure.message) {
                    "no-backup" -> "لا توجد نسخة لهذا التطبيق على Drive."
                    "empty-backup" -> "لا يحتوي الملف على بيانات قراءة قابلة للاستعادة."
                    else -> "تعذر إتمام النسخ أو الاستعادة. تحقق من الصلاحية والاتصال وصيغة الملف."
                })
            } finally {
                if (!awaitingChoice) busy = false
            }
        }
    }

    private fun confirmRestore(imported: JSONObject) {
        var confirmed = false
        val dialog = AlertDialog.Builder(activity)
            .setTitle("استعادة النسخة")
            .setMessage("ستُستبدل الإعدادات وبيانات القراءة الموجودة في الملف. تبقى الحقول غير الموجودة فيه كما هي على هذا الجهاز.")
            .setNegativeButton("إلغاء", null)
            .setPositiveButton("استعادة") { _, _ ->
                confirmed = true
                restore(imported)
            }.create()
        dialog.setOnDismissListener { if (!confirmed) busy = false }
        dialog.show()
    }

    private fun restore(imported: JSONObject) {
        restoring = true
        ui.launch {
            val value = try {
                withContext(Dispatchers.IO) {
                    synchronized(storageLock) {
                        archive.merge(archive.sanitize(readStored(), strict = false), imported).also(::write)
                    }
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
        busy = false
    }

    private companion object {
        val storageLock = Any()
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
        request("POST", "/upload/drive/v3/files?uploadType=multipart", "multipart/related; boundary=$boundary",
            first.toByteArray() + bytes + "\r\n--$boundary--\r\n".toByteArray())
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
