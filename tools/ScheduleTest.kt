package org.aqimu.tilawa

fun main() {
    val day = 86_400_000L
    check(SchedulePolicy.BACKUP_PERIOD == 900_000L)
    check(SchedulePolicy.UPDATE_PERIOD == 43_200_000L)
    for ((interval, count) in listOf(SchedulePolicy.UPDATE_PERIOD to 2, SchedulePolicy.BACKUP_PERIOD to 96)) {
        var previous = 0L
        var calls = 0
        for (now in day until day * 2 step 60_000L) {
            if (SchedulePolicy.newWindow(now, previous, interval)) {
                previous = now
                calls++
            }
            check(!SchedulePolicy.newWindow(now, previous, interval))
        }
        check(calls == count)
        check(SchedulePolicy.newWindow(day * 2, previous, interval))
        check(!SchedulePolicy.newWindow(day * 2, day * 2 - 1000, interval))
        check(!SchedulePolicy.newWindow(day * 2 - 1, day * 2, interval))
        check(SchedulePolicy.newWindow(day * 2, day * 2 - interval + 1000, interval))
        check(SchedulePolicy.newWindow(day, previous, interval))
    }
    fun key(reader: String = "بيانات", update: String = "manual", backup: String = "auto") =
        SchedulePolicy.fingerprint(reader, update, backup)
    check(key().length == 64 && key() == key())
    check(key("تغيير") != key())
    check(key(update = "notify") != key())
    check(key(update = "auto") != key())
    check(key(backup = "manual") != key())
    check(SchedulePolicy.pauseAfterRestore("A", "B", "auto"))
    check(SchedulePolicy.pauseAfterRestore("A", null, null))
    check(SchedulePolicy.pauseAfterRestore("A", "A", "manual"))
    check(!SchedulePolicy.pauseAfterRestore("A", "A", "auto"))
    check(!SchedulePolicy.pauseAfterRestore("A", "A", null))
    check(!SchedulePolicy.pauseAfterRestore(null, "A", "auto"))
    println("Passed: backup/update windows, duplicates, clock rollback, change detection and Drive restore account isolation")
}
