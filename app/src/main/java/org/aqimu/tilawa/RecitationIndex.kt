package org.aqimu.tilawa

// Published job numbers and cache identifiers must remain stable across upgrades.
// For chapter sources, an empty folder selects a signed manifest of full HTTPS URLs.
internal data class Voice(val job: Int, val chapter: Boolean, val folder: String)
internal val voiceIndex = mapOf(
    "m123" to Voice(1123, true, "mishary-alafasy/r1"),
    "hadr" to Voice(833, true, ""),
    "m152" to Voice(1152, true, "yasser-salama/r1"),
    "m118" to Voice(1118, true, "mahmoud-husary/r1"),
    "m119" to Voice(1119, true, "mahmoud-husary/r2"),
    "m332" to Voice(1332, true, "mahmoud-husary/r6"),
    "m5" to Voice(1005, true, "ahmad-ajmi/r1"),
    "m24" to Voice(1024, true, "khalifa-tunaiji/r1"),
    "m30" to Voice(1030, true, "saad-ghamdi/r1"),
    "m51" to Voice(1051, true, "abdulbasit-abdulsamad/r1"),
    "m53" to Voice(1053, true, "abdulbasit-abdulsamad/r3"),
    "m54" to Voice(1054, true, "abdulrahman-sudais/r1"),
    "m76" to Voice(1076, true, "ali-jaber/r1"),
    "m81" to Voice(1081, true, "fares-abbad/r1"),
    "m102" to Voice(1102, true, "maher-muaiqly/r1"),
    "m112" to Voice(1112, true, "muhammad-minshawi/r1"),
)
