package org.aqimu.tilawa

import java.security.MessageDigest

internal object SchedulePolicy {
    const val BACKUP_PERIOD = 15L * 60_000
    const val UPDATE_PERIOD = 12L * 60 * 60_000

    // Block boundary bursts while tolerating JobScheduler jitter. A large clock
    // correction resets the window, but small backward steps must not retrigger it.
    fun newWindow(now: Long, previous: Long, period: Long): Boolean =
        previous <= 0 || previous - now >= period ||
            (now / period != previous / period && now - previous >= period - 60_000L)

    // Never hash savedAt, account identity or temporary download status.
    fun fingerprint(reader: String, update: String, backup: String): String {
        val hash = MessageDigest.getInstance("SHA-256")
        hash.update("$update:$backup:".toByteArray())
        return hash.digest(reader.toByteArray()).joinToString("") { "%02x".format(it) }
    }
}
