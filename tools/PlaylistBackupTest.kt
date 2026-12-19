package org.aqimu.tilawa

import org.json.JSONObject

// Android runtime test. Pass the generated verse-counts.txt as one CSV argument.
fun main(args: Array<String>) {
    var loads = 0
    val archive = ReaderBackup { loads++; args.single().split(',').map(String::toInt) }
    check(archive.sanitize("""{"playlists":[]}""").getJSONArray("playlists").length() == 0)
    check(loads == 0)
    fun part(first: String, last: String, kind: String = "verse") =
        """{"kind":"$kind","first":"$first","last":"$last"}"""
    fun playlist(name: String, items: String) = """{"name":"$name","items":[$items]}"""
    fun saved(entries: String) = """{"playlists":[$entries]}"""
    val intro = part("1:1", "1:7", "chapter")
    val opening = part("2:1", "2:5", "page")
    val closing = part("78:1", "114:6", "juz")
    val verse = part("2:255", "2:255")
    val first = playlist("ورد", "$intro,$opening,$closing,$verse,$intro")
    val next = playlist("تلاوة", part("1:7", "2:2"))
    val canonical = saved("$next,$first")
    val clean = archive.sanitize(canonical)
    val restored = archive.unpack(archive.pack(clean))
    check(restored.toString() == canonical)
    check(archive.merge(restored, JSONObject("""{"ui":"calm"}""")).contains("تلاوة"))
    check(JSONObject(archive.merge(restored, JSONObject(saved("")))).getJSONArray("playlists").length() == 0)
    val legacy = JSONObject(canonical).put("reciter", "salama")
    legacy.getJSONArray("playlists").getJSONObject(0).put("reciter", "husary")
        .getJSONArray("items").getJSONObject(0).put("reciter", "abasitm")
    val migrated = archive.unpack(archive.pack(archive.sanitize(legacy.toString())))
    check(migrated.getString("reciter") == "m152")
    val oldList = migrated.getJSONArray("playlists").getJSONObject(0)
    check(oldList.getString("reciter") == "m118")
    check(oldList.getJSONArray("items").getJSONObject(0).getString("reciter") == "m51")
    val custom = JSONObject(canonical)
    custom.getJSONArray("playlists").getJSONObject(0).put("playback",
        JSONObject().put("speed", 0.8).put("each", 3).put("count", 0).put("delay", 5))
    val settings = archive.unpack(archive.pack(archive.sanitize(custom.toString())))
        .getJSONArray("playlists").getJSONObject(0).getJSONObject("playback")
    check(settings.getDouble("speed") == 0.8 && settings.getInt("each") == 3)
    check(settings.getInt("count") == 0 && settings.getInt("delay") == 5)
    for (edition in listOf("classic", "classic-color")) {
        val withEdition = JSONObject(canonical).put("edition",edition)
        check(archive.sanitize(withEdition.toString()).toString() == withEdition.toString())
    }
    val book = part("1:1", "114:6")
    archive.sanitize(saved(playlist("أ".repeat(80), "$book,$book")))
    archive.sanitize(saved(playlist("ن", List(2000){ verse }.joinToString(","))))
    val invalid = listOf(
        playlist("  ", verse), playlist("أ".repeat(81), verse), playlist("أ", ""),
        playlist("أ", part("1:0","1:2")), playlist("أ", part("1:8","2:1")),
        playlist("أ", part("1:01","1:2")), playlist("أ", part("2:1","1:7")),
        playlist("أ", part("1:1","114:7")), playlist("أ", part("1:1","1:2","unknown")),
        playlist("أ", "$book,$book,$verse"), playlist("أ", List(2001){ verse }.joinToString(","))
    )
    for (bad in invalid) {
        check(runCatching { archive.sanitize(saved(bad)) }.isFailure)
        check(archive.sanitize(saved("$first,$bad"), strict = false).toString() == saved(first))
    }
    val extras = saved(first).replace("\"kind\":", "\"url\":\"ignore\",\"kind\":")
    check(archive.sanitize(extras).toString() == saved(first))
    check(loads == 1)
    println("PASS playlist backup, restore, order, duplicate intervals, limits, legacy merge, editions")
}
