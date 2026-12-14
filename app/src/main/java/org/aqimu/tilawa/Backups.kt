package org.aqimu.tilawa

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.net.Uri
import androidx.core.content.FileProvider
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.Scope
import kotlinx.coroutines.*
import org.json.JSONObject
import java.io.InputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID

private const val MAX_BACKUP = 4 * 1024 * 1024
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
    private val restored: (String) -> Unit
) {
    private val preferences = activity.getSharedPreferences("reader", Activity.MODE_PRIVATE)
    private var busy = false
    private var cloudAction: String? = null
    private val keys = setOf("theme", "edition", "page", "hide", "pronunciation", "selection", "marks", "notes",
        "lists", "errors", "tested", "khatma", "readingSeconds", "listeningSeconds")

    fun read(): String = preferences.getString("data", "{}") ?: "{}"
    fun save(value: String): Boolean {
        val safe = runCatching { validate(value) }.getOrNull() ?: return false
        preferences.edit().putString("data", safe).apply()
        return true
    }

    private fun validate(value: String): String {
        require(value.toByteArray().size <= MAX_BACKUP - 256)
        val source = JSONObject(value)
        val clean = JSONObject()
        for (key in keys) if (source.has(key)) clean.put(key, source.get(key))
        return clean.toString()
    }

    private fun pack(): ByteArray = JSONObject().put("format", "org.aqimu.tilawa.backup")
        .put("version", 1).put("savedAt", System.currentTimeMillis())
        .put("reader", JSONObject(read())).toString().toByteArray()

    private fun unpack(bytes: ByteArray): String {
        val archive = JSONObject(bytes.toString(Charsets.UTF_8))
        require(archive.getString("format") == "org.aqimu.tilawa.backup" && archive.getInt("version") == 1)
        return validate(archive.getJSONObject("reader").toString())
    }

    fun run(action: String) {
        if (busy || cloudAction != null) return
        when (action) {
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
                    val folder = File(activity.cacheDir, "share-backup").apply { mkdirs() }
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
        runCatching { activity.startActivityForResult(intent, code) }.onFailure { message("تعذر فتح منتقي الملفات.") }
    }

    fun result(code: Int, result: Int, data: Intent?) {
        if (code == CONSENT) {
            if (result != Activity.RESULT_OK) { cloudAction = null; return }
            runCatching { Identity.getAuthorizationClient(activity).getAuthorizationResultFromIntent(data) }
                .onSuccess(::authorize).onFailure { authFailed() }
            return
        }
        if (result != Activity.RESULT_OK) return
        val uri = data?.data ?: return
        when (code) {
            EXPORT -> transfer {
                activity.contentResolver.openOutputStream(uri, "wt")!!.use { it.write(pack()) }
                null
            }
            IMPORT -> transfer {
                activity.contentResolver.openInputStream(uri)!!.use { unpack(readLimited(it)) }
            }
        }
    }

    private fun authorize(result: AuthorizationResult) {
        val pending = result.pendingIntent
        if (pending != null) {
            runCatching { activity.startIntentSenderForResult(pending.intentSender, CONSENT, null, 0, 0, 0) }
                .onFailure { authFailed() }
            return
        }
        val action = cloudAction
        cloudAction = null
        val token = result.accessToken
        if (token.isNullOrEmpty() || result.grantedScopes.none {
            it == DRIVE_SCOPE || it == "https://www.googleapis.com/auth/drive.appfolder"
        }) { authFailed(); return }
        transfer {
            val drive = PrivateDrive(token)
            val id = drive.latest()
            if (action == "upload") {
                drive.upload(id, pack())
                null
            } else {
                if (id == null) throw IllegalStateException("no-backup")
                unpack(drive.download(id))
            }
        }
    }

    private fun authFailed() {
        cloudAction = null
        message("تعذر تفويض Google. إذا لم يُربط توقيع هذه النسخة مع Google، استخدم حفظ ملف النسخة واختر Drive.")
    }

    private fun transfer(action: () -> String?) {
        if (busy) return
        busy = true
        ui.launch {
            try {
                val value = withContext(Dispatchers.IO) { action() }
                if (value == null) message("تم حفظ النسخة الاحتياطية.")
                else AlertDialog.Builder(activity)
                    .setTitle("استعادة النسخة")
                    .setMessage("ستحل بيانات النسخة محل إعداداتك وسجلّك الحاليين على هذا الجهاز.")
                    .setNegativeButton("إلغاء", null)
                    .setPositiveButton("استعادة") { _, _ -> save(value); restored(value) }.show()
            } catch (failure: Exception) {
                if (failure is CancellationException) throw failure
                message(if (failure.message == "no-backup") "لا توجد نسخة لهذا التطبيق على Drive."
                else "تعذر إتمام النسخ أو الاستعادة. تحقق من الصلاحية والاتصال وصيغة الملف.")
            } finally { busy = false }
        }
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

private class PrivateDrive(private val token: String) {
    fun latest(): String? {
        val q = Uri.encode("name = '$BACKUP_NAME' and trashed = false")
        val fields = Uri.encode("files(id)")
        val json = request("GET", "/drive/v3/files?spaces=appDataFolder&q=$q&orderBy=modifiedTime%20desc&pageSize=1&fields=$fields")
        return JSONObject(json.toString(Charsets.UTF_8)).getJSONArray("files").optJSONObject(0)?.getString("id")
    }
    private fun file(id: String): String {
        require(id.matches(Regex("[A-Za-z0-9_-]{1,256}")))
        return "/drive/v3/files/$id"
    }
    fun download(id: String): ByteArray = request("GET", file(id) + "?alt=media")
    fun upload(id: String?, bytes: ByteArray) {
        if (id != null) {
            request("PATCH", "/upload" + file(id) + "?uploadType=media", "application/json", bytes)
            return
        }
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
