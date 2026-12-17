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

// The caller owns a digest-specific private file and validates the complete
// size, SHA-256, package, version and signing certificate before installation.
internal suspend fun receiveUpdate(
    part: File, size: Long, connect: () -> HttpURLConnection,
    progress: (Long) -> Unit, retry: (Int, String) -> Unit,
    chunkSize: Long = 32L * 1024 * 1024
) {
    require(chunkSize > 0)
    if (part.length() > size && !part.delete()) throw UpdateProblem("تعذر تنظيف ملف تحديث سابق.")
    var failures = 0
    val buffer = ByteArray(65536)
    while (part.length() < size) {
        currentCoroutineContext().ensureActive()
        val offset = part.length()
        progress(offset)
        val conn = connect()
        try {
            conn.useCaches = false
            conn.setRequestProperty("Accept-Encoding", "identity")
            val limit = minOf(size - offset, chunkSize) + offset - 1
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
