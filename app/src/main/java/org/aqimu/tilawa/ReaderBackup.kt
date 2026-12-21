package org.aqimu.tilawa

import android.util.JsonReader
import android.util.JsonToken
import org.json.JSONArray
import org.json.JSONObject
import java.io.StringReader
import java.nio.ByteBuffer

internal const val MAX_BACKUP = 16 * 1024 * 1024
private const val MAX_READER_BYTES = MAX_BACKUP - 256
private const val BACKUP_FORMAT = "org.aqimu.tilawa.backup"

internal class ReaderBackup(loadCounts: () -> List<Int>) {
    // Prefix totals keep even a complete Quran interval constant-time on save.
    private val offsets by lazy {
        val counts = loadCounts()
        IntArray(counts.size + 1).also { sums ->
            counts.forEachIndexed { i, size -> sums[i + 1] = sums[i] + size }
        }
    }
    private fun ordinal(key: String): Int? {
        if (key.length !in 3..7) return null
        val chapter = key.substringBefore(':').toIntOrNull() ?: return null
        val verse = key.substringAfter(':', "").toIntOrNull() ?: return null
        if (chapter !in 1..offsets.lastIndex || key != "$chapter:$verse") return null
        val before = offsets[chapter - 1]
        return if (verse in 1..(offsets[chapter] - before)) before + verse else null
    }

    private fun isVerse(key: String) = ordinal(key) != null

    fun sanitize(reader: String, strict: Boolean = true): JSONObject {
        // A UTF-16 code unit takes at most three UTF-8 bytes. Avoid an extra
        // full-size encoding on every ordinary page checkpoint.
        require(reader.length <= MAX_READER_BYTES / 3 || reader.toByteArray().size <= MAX_READER_BYTES)
        return sanitize(objectFrom(reader), strict)
    }

    fun pack(reader: JSONObject): ByteArray {
        require(reader.length() > 0) { "empty-backup" }
        return JSONObject().put("format", BACKUP_FORMAT)
            .put("version", 1).put("savedAt", System.currentTimeMillis())
            .put("reader", reader).toString().toByteArray().also { require(it.size <= MAX_BACKUP) }
    }

    fun unpack(bytes: ByteArray): JSONObject {
        require(bytes.size <= MAX_BACKUP)
        val text = Charsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString()
        val archive = objectFrom(text)
        require(archive.opt("format") == BACKUP_FORMAT && integer(archive.opt("version"), 1L..1L) == 1L)
        return sanitize(archive.getJSONObject("reader"), strict = true).also {
            require(it.length() > 0) { "empty-backup" }
        }
    }

    fun merge(current: JSONObject, imported: JSONObject): String {
        // Older snapshots may contain a page but no preferences for experimental
        // features. Keep local choices instead of resetting unrelated switches.
        if (imported.has("pronunciation") && !imported.has("speechDefaults"))
            current.remove("speechDefaults")
        // A legacy zero was the old default. Never inherit the explicit-choice
        // marker from the destination when importing that older timer value.
        if (imported.has("silenceSeconds") && !imported.has("silenceConfigured"))
            current.remove("silenceConfigured")
        if (imported.has("page")) {
            if (current.opt("page") != imported.opt("page")) current.remove("selection")
            current.remove("lastWord")
            current.remove("hintFrom")
            current.remove("shownThrough")
        }
        for (key in imported.keys()) current.put(key, imported.get(key))
        return current.toString().also { require(it.toByteArray().size <= MAX_READER_BYTES) }
    }

    private fun sanitize(source: JSONObject, strict: Boolean): JSONObject = JSONObject().apply {
        for (key in source.keys()) {
            val value = source.get(key)
            val field = when (key) {
                "ui" -> choice(value, setOf("light", "dark", "calm"))
                "updateMode" -> choice(value, setOf("manual", "notify", "auto"))
                "backupMode" -> choice(value, setOf("manual", "auto"))
                "stopMode" -> if (value == "pause") "both" else choice(value, setOf("both", "end"))
                "silenceSeconds" -> integer(value, 0L..300L)?.takeIf { it == 0L || it >= 10L }
                "activity" -> activity(value)
                "examSettings" -> {
                    val input = value as JSONObject
                    JSONObject().apply {
                        if (input.has("mode")) put("mode", requireNotNull(choice(input.get("mode"), setOf("questions","minutes","unlimited"))))
                        for ((field, range) in mapOf("questions" to 1L..99L, "minutes" to 1L..60L, "lines" to 2L..15L)) {
                            if (input.has(field)) put(field, requireNotNull(integer(input.get(field), range)))
                        }
                        for (field in listOf("extend","sound","vibration")) if (input.has(field)) put(field, input.get(field) as Boolean)
                    }
                }
                "review" -> review(value)
                "sessionCue" -> choice(value, setOf("vibrate", "sound"))
                "awake", "spacing", "paperUI", "silenceConfigured", "replayMask", "hideVerseMarks" -> value as? Boolean
                "weight" -> choice(value, setOf("original", "medium", "bold", "heavy"))
                "practice" -> record(value, strict) { id, count ->
                    if (isVerse(id.substringBeforeLast(':')) && id.substringAfterLast(':').toIntOrNull() in 1..500)
                        integer(count, -8L..8L) else null
                }
                "theme" -> choice(value, themes)
                "edition" -> choice(value, editions)
                "page" -> integer(value, 1L..604L)
                "hide", "pronunciation", "zoomed", "colorReading", "colorOmissions", "speechDefaults" -> value as? Boolean
                "reciter" -> reciter(value) ?: continue
                "favoriteReciters" -> (value as? JSONArray)?.let { ids ->
                    val favorites = linkedSetOf<String>()
                    for (i in 0 until ids.length()) {
                        reciter(ids.opt(i) ?: continue)?.let(favorites::add)
                        if (favorites.size == 10) break
                    }
                    JSONArray(favorites.toList())
                }
                "commentary" -> choice(value, setOf("easy", "short", "words"))
                "lastWord", "shownThrough", "hintFrom" -> (value as? String)?.takeIf {
                    isVerse(it.substringBeforeLast(':')) && it.substringAfterLast(':').toIntOrNull() in 1..500
                }
                "selection" -> if (value === JSONObject.NULL) value else verse(value)
                "marks" -> array(value, strict, ::verse)
                "playlists" -> array(value, strict, ::playlist)
                "notes" -> record(value, strict) { id, text ->
                    if (isVerse(id)) boundedText(text, 1500) else null
                }
                "lists" -> record(value, strict) { name, verses ->
                    if (name.isNotBlank() && name.length <= 50) array(verses, strict, ::verse) else null
                }
                "errors" -> recentErrors(value, strict)
                "tested" -> record(value, strict) { page, status ->
                    val number = page.toIntOrNull()
                    if (number != null && number in 1..604 && page == number.toString())
                        choice(status, scores) else null
                }
                "khatma" -> array(value, strict) { integer(it, 1L..604L) }
                "readingSeconds", "listeningSeconds" -> integer(value, wholeNumbers)
                else -> continue
            }
            require(!strict || field != null)
            if (field != null) put(key, field)
        }
    }

    private fun verse(value: Any?): String? = (value as? String)?.takeIf(::isVerse)

    // Preserve the user's order and intentional repeats. Never silently keep
    // only part of a malformed playlist or import extra fields from a backup.
    private fun playlist(value: Any): JSONObject? {
        val source = value as? JSONObject ?: return null
        val name = (source.opt("name") as? String)?.trim() ?: return null
        if (name.length !in 1..80) return null
        val input = source.opt("items") as? JSONArray ?: return null
        if (input.length() !in 1..2000) return null
        val items = JSONArray()
        var remaining = 12472
        for (i in 0 until input.length()) {
            val item = input.optJSONObject(i) ?: return null
            val kind = item.opt("kind") as? String ?: return null
            if (kind !in playlistKinds) return null
            val first = item.opt("first") as? String ?: return null
            val last = item.opt("last") as? String ?: return null
            val start = ordinal(first) ?: return null
            val end = if (first == last) start else ordinal(last) ?: return null
            if (end < start) return null
            remaining -= end - start + 1
            if (remaining < 0) return null
            items.put(JSONObject().put("kind", kind).put("first", first).put("last", last).also { part ->
                reciter(item.optString("reciter"))?.let { part.put("reciter", it) }
            })
        }
        return JSONObject().put("name", name).put("items", items).also { result ->
            reciter(source.optString("reciter"))?.let { result.put("reciter", it) }
            source.optJSONObject("playback")?.let { playback ->
                val each = (playback.opt("each") as? Number)?.toString()?.toIntOrNull()
                val count = (playback.opt("count") as? Number)?.toString()?.toIntOrNull()
                val delay = (playback.opt("delay") as? Number)?.toString()?.toIntOrNull()
                val speed = (playback.opt("speed") as? Number)?.toDouble()
                if (each != null && each in 0..5 && count != null && count in 0..5 &&
                    delay != null && delay in 0..10 && speed != null && speed in 0.3..2.0 &&
                    speed * 10 == (speed * 10).toInt().toDouble()) {
                    result.put("playback", JSONObject().put("each", each).put("count", count)
                        .put("delay", delay).put("speed", speed))
                }
            }
            val uid = source.opt("uid") as? String
            if (uid != null && uid.matches(Regex("[0-9a-f]{32}"))) result.put("uid", uid)
        }
    }

    // Keep only ten summaries even when importing a large legacy archive.
    // Equal timestamps retain their original order.
    private fun recentErrors(value: Any, strict: Boolean): JSONArray? {
        val items = value as? JSONArray ?: return null
        val recent = mutableListOf<JSONObject>()
        for (i in 0 until items.length()) {
            val item = error(items.get(i))
            require(!strict || item != null)
            if (item == null) continue
            val date = item.getLong("date")
            val at = recent.indexOfFirst { it.getLong("date") > date }
            if (at < 0) recent.add(item) else recent.add(at, item)
            if (recent.size > 10) recent.removeAt(0)
        }
        return JSONArray(recent)
    }

    private val kinds = setOf("wrong_word", "omitted_word", "skipped_passage", "added_word",
        "omission", "insertion", "substitution")

    private fun error(value: Any?): JSONObject? {
        val item = value as? JSONObject ?: return null
        val key = verse(item.opt("key")) ?: return null
        val date = integer(item.opt("date"), wholeNumbers) ?: return null
        val kind = item.optString("kind").takeIf { it in kinds } ?: "other"
        return JSONObject().put("key", key).put("date", date).put("kind", kind).apply {
                integer(item.opt("word"), 1L..500L)?.let { put("word", it) }
                val recording = item.optString("recording")
                if (recording.matches(Regex("[0-9]{13}-[a-f0-9]{32}"))) {
                    put("recording", recording)
                    put("at", integer(item.opt("at"), 0L..2147483647L) ?: 0L)
                }
            }
    }

    private fun review(value: Any): JSONObject? {
        val source = value as? JSONObject ?: return null
        val ids = mutableSetOf<String>()
        val groups = array(source.get("groups"),true) { raw ->
            val group = raw as JSONObject
            val id = group.get("id") as String
            require(id.matches(Regex("[a-zA-Z0-9]{1,40}")) && ids.add(id))
            val name = requireNotNull(boundedText(group.get("name"),60))
            require(name.isNotBlank())
            val kind = requireNotNull(choice(group.get("kind"),setOf("memorize","review")))
            val keys = requireNotNull(array(group.get("keys"),true,::verse))
            require(keys.length() in 1..6236)
            JSONObject().put("id",id).put("name",name).put("kind",kind).put("keys",keys).apply {
                integer(group.opt("score100"),0L..10000L)?.let { put("score100",it) }
            }
        } ?: return null
        val active = source.get("active") as String
        require(active.isEmpty() || active == "memory" || active in ids)
        return JSONObject().put("active",active).put("groups",groups)
    }

    private fun activity(value: Any): JSONObject? {
        val data = value as? JSONObject ?: return null
        val id = Regex("[a-zA-Z0-9]{0,40}")
        val mode = setOf("browse", "voice", "manual", "listen")
        val bucket = Regex("[0-9]{4}-(0[1-9]|1[0-2])[|](browse|voice|manual|listen)[|][^|]{1,40}[|][a-zA-Z0-9]{0,40}")
        fun entry(raw: Any, plan: Boolean): JSONObject {
            val item = raw as JSONObject
            val from = requireNotNull(integer(item.opt("from"), 1L..604L))
            val to = requireNotNull(integer(item.opt("to"), from..604L))
            val kind = requireNotNull(boundedText(item.get("kind"),40))
            require(kind.isNotBlank() && '|' !in kind)
            val field = if (plan) "id" else "plan"
            val ref = item.get(field) as String
            require(id.matches(ref) && (!plan || ref.isNotEmpty()))
            return JSONObject().put(field, ref).put("kind", kind).put("from", from).put("to", to).apply {
                if (plan) {
                    // Older goals count pages. A page can hold several complete
                    // surahs, so daily units are not bounded by the page span.
                    val unit = if (item.has("unit")) item.get("unit") as String else "p"
                    val limit = requireNotNull(goalLimits[unit])
                    if (item.has("unit")) put("unit", unit)
                    if (item.has("dailyMinutes")) put("dailyMinutes",requireNotNull(integer(item.opt("dailyMinutes"),1L..1440L)))
                    if (item.has("duration")) put("duration",requireNotNull(integer(item.opt("duration"),1L..999L)))
                    if (item.has("daily")) put("daily",requireNotNull(integer(item.opt("daily"),1L..limit.toLong())))
                    if (item.has("readDay") && item.has("readPages")) {
                        val date = item.getString("readDay")
                        requireGoalDay(date)
                        val pages = requireNotNull(record(item.get("readPages"), false) { key, raw ->
                            val number = key.toLongOrNull()
                            val bits = boundedText(raw, 256)
                            if (number == null || number !in from..to || number.toString() != key || bits == null) null
                            else bits.takeIf { it == "*" || (it.length % 4 == 0 && coverageBits.matches(it)) }
                        })
                        if (pages.length() > 0) {
                            put("readDay", date)
                            put("readPages", pages)
                        }
                    }
                    if (item.has("partialUnits")) {
                        // All 114 one-based surah IDs with dates, separators and no trailing comma.
                        val progress = requireNotNull(boundedText(item.get("partialUnits"), 1601))
                        validatePartialUnits(progress, limit)
                        put("partialUnits", progress)
                    }
                    for (key in goalFlags) {
                        if (item.has(key)) put(key, item.get(key) as Boolean)
                    }
                    if (item.has("cycleStart")) {
                        val stamp = item.getLong("cycleStart")
                        require(stamp in 1L..253402300799999L)
                        put("cycleStart", stamp)
                    }
                    if (item.has("cycles")) {
                        val cycles = item.get("cycles") as JSONArray
                        require(cycles.length() <= 10)
                        for (index in 0 until cycles.length()) requireGoalDay(cycles.get(index) as String)
                        put("cycles", cycles)
                    }
                    if (item.has("days")) put("days", requireNotNull(integer(item.opt("days"), 0L..127L)))
                    for (key in listOf("startDay", "until")) {
                        if (!item.has(key)) continue
                        val day = requireNotNull(boundedText(item.get(key), 10))
                        requireGoalDay(day)
                        put(key, day)
                    }
                    if (item.has("policy")) put("policy", requireNotNull(choice(item.get("policy"), setOf("hold","calendar","spread","collect"))))
                    if (item.has("rounding")) put("rounding", requireNotNull(choice(item.get("rounding"), setOf("up","down","nearest"))))
                    if (item.has("ranges")) {
                        val ranges = requireNotNull(boundedText(item.get("ranges"), 512))
                        require(ranges.split(',').all { goalRange.matches(it) })
                        put("ranges", ranges)
                    }
                    put("name", requireNotNull(boundedText(item.get("name"), 60)))
                    put("done", requireNotNull(array(item.get("done"), true) { integer(it, from..to) }))
                } else {
                    if (item.has("recording") && item.optString("mode") == "voice") {
                        val refId = item.getString("recording")
                        require(refId.matches(Regex("[0-9]{13}-[a-f0-9]{32}")))
                        put("recording",refId)
                    }
                    if (item.has("verses")) put("verses",requireNotNull(integer(item.get("verses"),0L..6236L)))
                    if (item.has("seconds")) put("seconds",requireNotNull(integer(item.get("seconds"),1L..86400L)))
                    if (item.has("minutes")) put("minutes", requireNotNull(integer(item.get("minutes"),1L..1440L)))
                    if (item.has("count")) put("count", requireNotNull(integer(item.opt("count"), 1L..9_007_199_254_740_991L)))
                    if (item.has("partial")) put("partial", item.get("partial") as Boolean)
                    put("date", requireNotNull(integer(item.opt("date"), 0L..253402300799999L)))
                    put("mode", requireNotNull(choice(item.get("mode"), mode)))
                }
            }
        }
        val active = data.optString("active")
        require(id.matches(active))
        return JSONObject().put("active", active)
            .apply {
                if (data.has("pastDays")) put("pastDays", requireNotNull(record(data.get("pastDays"), true) { stamp, raw ->
                    val day = java.time.LocalDate.parse(stamp)
                    require(day.year in 1970..9999)
                    val numbers = raw as JSONArray
                    require(numbers.length() == 5)
                    JSONArray().apply {
                        for (i in 0..4) put(requireNotNull(integer(numbers.get(i), if (i == 2) 0L..1L else wholeNumbers)))
                    }
                }))
            }
            .put("plans", requireNotNull(array(data.opt("plans") ?: JSONArray(), true) { entry(it, true) }))
            .put("history", requireNotNull(array(data.opt("history") ?: JSONArray(), true) { entry(it, false) }))
            .put("totals", requireNotNull(record(data.opt("totals") ?: JSONObject(), true) { name, count ->
                if (bucket.matches(name)) integer(count, wholeNumbers) else null
            }))
    }

    private fun array(value: Any, strict: Boolean, map: (Any) -> Any?): JSONArray? {
        val items = value as? JSONArray ?: return null
        return JSONArray().apply {
            for (index in 0 until items.length()) {
                val item = map(items.get(index))
                require(!strict || item != null)
                if (item != null) put(item)
            }
        }
    }

    private fun record(value: Any, strict: Boolean, map: (String, Any) -> Any?): JSONObject? {
        val items = value as? JSONObject ?: return null
        return JSONObject().apply {
            for (key in items.keys()) {
                val item = map(key, items.get(key))
                require(!strict || item != null)
                if (item != null) put(key, item)
            }
        }
    }

    // Restore pre-timing backups before filtering against the current catalog.
    private fun reciter(value: Any): String? = choice(when (value) {
        "afasy" -> "m123"
        "salama" -> "m152"
        "husary" -> "m118"
        "ahusm" -> "m119"
        "ahust" -> "m332"
        "aghamdi" -> "m30"
        "abasitm" -> "m51"
        "abasitr" -> "m53"
        "asudais" -> "m54"
        "amaher" -> "m102"
        "aminr" -> "m112"
        else -> value
    }, RecitationFiles.ids)

    private fun choice(value: Any, options: Set<String>): String? =
        (value as? String)?.takeIf { it in options }

    private fun boundedText(value: Any, max: Int): String? = (value as? String)?.takeIf { it.length <= max }

    private fun integer(value: Any?, range: LongRange): Long? {
        if (value !is Number) return null
        val rounded = value.toLong()
        return rounded.takeIf { it in range && value.toDouble() == it.toDouble() }
    }

    private fun objectFrom(text: String): JSONObject {
        JsonReader(StringReader(text)).use { reader ->
            require(reader.peek() == JsonToken.BEGIN_OBJECT)
            val value = readValue(reader, 0) as JSONObject
            require(reader.peek() == JsonToken.END_DOCUMENT)
            return value
        }
    }

    // Validate depth and duplicate keys while building the tree. A second,
    // permissive JSONObject(text) parse would re-read the entire history.
    private fun readValue(reader: JsonReader, depth: Int): Any {
        require(depth <= 12)
        return when (reader.peek()) {
            JsonToken.BEGIN_OBJECT -> JSONObject().apply {
                reader.beginObject()
                while (reader.hasNext()) {
                    val key = reader.nextName()
                    require(!has(key))
                    put(key, readValue(reader, depth + 1))
                }
                reader.endObject()
            }
            JsonToken.BEGIN_ARRAY -> JSONArray().apply {
                reader.beginArray()
                while (reader.hasNext()) put(readValue(reader, depth + 1))
                reader.endArray()
            }
            JsonToken.STRING -> reader.nextString()
            JsonToken.NUMBER -> reader.nextString().let { number ->
                number.toLongOrNull() ?: number.toDouble().also { require(it.isFinite()) }
            }
            JsonToken.BOOLEAN -> reader.nextBoolean()
            JsonToken.NULL -> { reader.nextNull(); JSONObject.NULL }
            else -> throw IllegalArgumentException("Unexpected JSON token")
        }
    }

    private companion object {
        val coverageBits = Regex("[A-Za-z0-9+/]+={0,2}")
        val goalLimits = mapOf("p" to 604, "s" to 114, "j" to 30, "h" to 60)
        val goalFlags = listOf("archived", "repeat", "memory", "browse", "anyAmount", "manzil",
            "strict", "noVoice", "noManual", "listen", "autoCycle", "weeks")
        fun requireGoalDay(day: String) {
            require(day.length == 10 && java.time.LocalDate.parse(day).toString() == day)
        }
        fun validatePartialUnits(progress: String, limit: Int) {
            if (progress.isEmpty()) return
            val seen = mutableSetOf<Int>()
            for (token in progress.splitToSequence(',')) {
                val id = requireNotNull(token.substringBefore(':').toIntOrNull())
                require(id in 1..limit && token.startsWith("$id:") && seen.add(id) && seen.size <= 114)
                requireGoalDay(token.substringAfter(':'))
            }
        }
        val goalRange = Regex("[psjh][0-9]{1,3}-[0-9]{1,3}")
        val themes = setOf("wheat", "straw", "claypaper", "sky", "spring", "fog", "gold", "silver", "ivory", "sand", "sage", "blue", "mint", "rose", "lilac", "white", "peach", "mist", "coffee", "latte", "linen", "oat", "clay", "stone", "pistachio", "night",
            "cream", "parchment", "honey", "apricot", "blush", "petal", "lavender", "periwinkle", "aqua", "eucalyptus", "olivepaper", "pearlgray")
        val editions = setOf("print", "color", "mono", "classic", "classic-color")
        val playlistKinds = setOf("chapter", "juz", "page", "verse")
        val scores = setOf("clean", "review")
        val wholeNumbers = 0L..9_007_199_254_740_991L
    }
}
