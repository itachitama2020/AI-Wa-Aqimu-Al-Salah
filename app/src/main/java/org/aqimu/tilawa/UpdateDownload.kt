package org.aqimu.tilawa

import java.io.*
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import javax.net.ssl.SSLException
import kotlinx.coroutines.*

internal class UpdateProblem(val detail: String) : IOException(detail)

internal fun updateReason(e: Exception): String = when {
    e is UpdateProblem -> e.detail
    e is UnknownHostException -> "تعذر الاتصال بخادم التحديث. تحقق من الشبكة."
    e is SocketTimeoutException -> "انتهت مهلة الاتصال بالخادم."
    e is SSLException -> "تعذر تأمين الاتصال. تحقق من وقت الجهاز والشبكة."
    e.message?.contains("ENOSPC") == true -> "مساحة التخزين غير كافية."
    e is IOException -> "انقطع الاتصال أو تعذرت كتابة الملف."
    else -> "تعذّر إكمال التحديث. أعد المحاولة."
}

internal fun httpFailure(status: Int) = UpdateProblem(when (status) {
    403, 429 -> "رفض الخادم الطلب ($status). انتظر قليلًا ثم أعد المحاولة."
    404 -> "ملف التحديث غير متاح على الخادم (404)."
    else -> "تعذّر الاتصال بخادم التحديث ($status)."
})

// The release note is an optional optimization hint, never a trust anchor.
// Hash the contiguous, compressed page or library records from the installed APK before
// copying any of them. ZIP offsets can change on each build.
internal data class PageHint(val start: Long, val length: Long, val hash: String, val libraries: Boolean = false) {
    private val kind get() = if (libraries) "libs" else "pages"
    val marker get() = "<!-- wartil-$kind-v1 $start $length $hash -->"
    val end get() = start + length
}

internal fun pageHint(notes: String, size: Long): PageHint? {
    val match = Regex("<!-- wartil-(pages|libs)-v1 ([0-9]{1,9}) ([0-9]{1,9}) ([a-f0-9]{64}) -->").find(notes) ?: return null
    val (kind, start, length, hash) = match.destructured
    val hint = PageHint(start.toLong(), length.toLong(), hash, kind == "libs")
    return hint.takeIf { it.start > 0 && it.length > 0 && it.end < size }
}

private suspend fun findPages(file: File, hint: PageHint, buffer: ByteArray): Long? {
    val job = currentCoroutineContext()
    val name = (if (hint.libraries) "lib/arm64-v8a/libonnxruntime.so" else "assets/pages/hafs/001.svg").toByteArray()
    return try {
        RandomAccessFile(file, "r").use { input ->
            // The publisher starts the reusable span at the first ZIP filename.
            val last = minOf(file.length() - hint.length, 64L * 1024 * 1024)
            var base = 0L
            while (base <= last) {
                job.ensureActive()
                input.seek(base)
                val n = input.read(buffer)
                if (n < name.size) break
                for (i in 0..n-name.size) {
                    if (buffer[i] != name[0] || !name.indices.all { buffer[i+it] == name[it] }) continue
                    val position = base + i
                    if (position > last) return@use null
                    input.seek(position)
                    var left = hint.length
                    val digest = java.security.MessageDigest.getInstance("SHA-256")
                    while (left > 0) {
                        job.ensureActive()
                        val bytes = minOf(left, buffer.size.toLong()).toInt()
                        input.readFully(buffer, 0, bytes)
                        digest.update(buffer, 0, bytes)
                        left -= bytes
                    }
                    val hash = digest.digest().joinToString("") { "%02x".format(it) }
                    return@use position.takeIf { hash == hint.hash }
                }
                base += n - name.size + 1
            }
            null
        }
    } catch (_: IOException) { null }
}

private suspend fun reusePages(part: File, installed: File, hint: PageHint, size: Long,
                               buffer: ByteArray, source: Long, progress: (Long) -> Unit) {
    val offset = part.length()
    if (part.parentFile!!.usableSpace < size - offset + 8_000_000L)
        throw UpdateProblem("مساحة التخزين غير كافية لإكمال التحديث.")
    RandomAccessFile(installed, "r").use { input ->
        input.seek(source + offset - hint.start)
        RandomAccessFile(part, "rw").use { output ->
            if (output.length() != offset) throw IOException("Partial changed")
            output.seek(offset)
            var count = offset
            val job = currentCoroutineContext()
            while (count < hint.end) {
                job.ensureActive()
                val n = minOf(hint.end - count, buffer.size.toLong()).toInt()
                input.readFully(buffer, 0, n)
                output.write(buffer, 0, n)
                count += n
                progress(count)
            }
        }
    }
}

// The caller owns a digest-specific private file and validates the complete
// size, SHA-256, package, version and signing certificate before installation.
internal suspend fun receiveUpdate(
    part: File, size: Long, connect: () -> HttpURLConnection,
    progress: (Long) -> Unit, retry: (Int, String) -> Unit,
    chunkSize: Long = 32L * 1024 * 1024,
    installed: File? = null, hint: PageHint? = null,
    network: (Long, Long) -> Unit = { _, _ -> }
) {
    require(chunkSize > 0)
    if (part.length() > size && !part.delete()) throw UpdateProblem("تعذر تنظيف ملف تحديث سابق.")
    var failures = 0
    val buffer = ByteArray(65536)
    val initial = part.length()
    val source = if (installed != null && hint != null && initial < hint.end)
        findPages(installed, hint, buffer) else null
    // Count only the unsaved bytes which must cross the network.
    val local = if (source != null && hint != null) hint.end - maxOf(initial, hint.start) else 0L
    var total = size - initial - local
    var received = 0L
    if (total > 0) network(0, total)
    while (part.length() < size) {
        currentCoroutineContext().ensureActive()
        val offset = part.length()
        progress(offset)
        if (source != null && installed != null && hint != null && offset in hint.start until hint.end) {
            reusePages(part, installed, hint, size, buffer, source, progress)
            failures = 0
            continue
        }
        val conn = connect()
        try {
            conn.useCaches = false
            conn.setRequestProperty("Accept-Encoding", "identity")
            val boundary = if (source != null && hint != null && offset < hint.start) hint.start else size
            val limit = minOf(boundary - offset, chunkSize) + offset - 1
            conn.setRequestProperty("Range", "bytes=$offset-$limit")
            val code = conn.responseCode
            val append = code == 206
            val end = when (code) {
                200 -> size // No range support: replay from byte zero without truncating a good prefix.
                206 -> {
                    val header = conn.getHeaderField("Content-Range").orEmpty()
                    val range = Regex("bytes ([0-9]+)-([0-9]+)/([0-9]+)").matchEntire(header)
                        ?: throw UpdateProblem("استجابة استئناف التنزيل غير صالحة.")
                    val (start, last, total) = range.destructured
                    val stop = last.toLongOrNull()
                    if (start.toLongOrNull() != offset || total.toLongOrNull() != size ||
                        stop == null || stop !in offset..limit)
                        throw UpdateProblem("نطاق الملف لا يطابق التحديث. أعد التحقق من الإصدار.")
                    stop + 1
                }
                408, 500, 502, 503, 504 -> throw IOException("HTTP $code")
                else -> throw httpFailure(code)
            }
            // Recompute after retries. Some servers ignore Range, then resume it.
            val reusable = if (source != null && hint != null)
                (hint.end - maxOf(offset, hint.start)).coerceAtLeast(0L) else 0L
            val required = received + if (append) size - offset - reusable else size
            if (required != total) {
                total = required
                network(received, total)
            }
            var count = if (append) offset else 0L
            val length = conn.contentLengthLong
            if (length >= 0 && length != end - count)
                throw UpdateProblem("حجم الملف الوارد لا يطابق التحديث.")
            val needed = size - count + 8_000_000L
            val free = part.parentFile!!.usableSpace + if (append) 0L else offset
            if (free < needed) throw UpdateProblem("مساحة التخزين غير كافية. أفرغ ${(needed-free)/1_000_000+1} م.ب. إضافية.")
            conn.inputStream.use { input ->
                if (part.length() != offset) throw IOException("Partial changed")
                // A server may ignore Range, then drop the replacement stream before
                // reaching our saved offset. Keep the existing suffix in that case.
                // Final SHA-256 and APK signature checks still run on the entire file.
                RandomAccessFile(part, "rw").use { output ->
                    output.seek(count)
                    val job = currentCoroutineContext()
                    while (count < end) {
                        job.ensureActive()
                        val n = input.read(buffer)
                        if (n < 0) throw EOFException()
                        if (count + n > end) throw UpdateProblem("تجاوز حجم التنزيل الحجم المتوقع.")
                        output.write(buffer, 0, n)
                        count += n
                        received += n
                        network(received, total)
                        if (count > offset) progress(count)
                    }
                }
            }
            failures = 0
        } catch (e: IOException) {
            currentCoroutineContext().ensureActive()
            if (e is UpdateProblem || e is SSLException || e.message?.contains("ENOSPC")==true || failures>=3) throw e
            retry(++failures, updateReason(e))
        } finally {
            conn.disconnect()
        }
        if (part.length() < size && failures > 0) delay(1000L shl failures)
    }
}
