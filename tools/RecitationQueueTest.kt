package org.aqimu.tilawa

fun main() {
    fun run(each:Int, count:Int, max:Int = 1000): List<String> {
        val q = RecitationQueue(listOf("2:13","2:14","2:15"))
        q.each = each
        q.count = count
        return buildList {
            do { add(q.key) } while (size < max && q.advance())
        }
    }
    for (i in 1..5) for (j in 1..5)
        check(run(i,j) == List(j) { (13..15).flatMap { n -> List(i) { "2:$n" } } }.flatten())
    check(run(0,1) == List(1000) { "2:13" })
    check(run(1,0) == List(1000) { "2:${13 + it % 3}" })
    val q = RecitationQueue(listOf("1:6","1:7"))
    q.each = 2
    check(!q.move(-1) && q.advance() && q.move(1) && !q.move(1))
    check(q.advance() && !q.advance())
    val segments = RecitationQueue(listOf("2:1","2:2","1:1","1:1"),setOf(0,2,3))
    segments.each = 2
    segments.count = 2
    val delays = buildList {
        while (segments.advance(1)) add(segments.gapMs)
    }
    check(delays == listOf(1,1,1,5,1,5,1,5,1,1,1,5,1,5,1).map { it * 1000L })
    check(segments.gapMs == 0L)
    val chapters = RecitationQueue(listOf("1:1","3:1","2:1"),setOf(1,2))
    check(chapters.advance(10) && chapters.gapMs == 5000L)
    check(chapters.move(1) && chapters.gapMs == 0L)
    check(chapters.move(-1) && chapters.gapMs == 0L)
    chapters.each = 0
    repeat(25) { check(chapters.advance(2) && chapters.gapMs == 2000L && chapters.index == 1) }
    check(runCatching { RecitationQueue(listOf("1:1"),setOf(1)) }.isFailure)
    check(runCatching { RecitationQueue(listOf("1:1"),setOf(-1)) }.isFailure)
    val doubled = RecitationQueue(List(RecitationQueue.LIMIT) { "1:1" }, setOf(0,6236))
    doubled.count = 0
    repeat(RecitationQueue.LIMIT * 2) {
        check(doubled.advance() && doubled.index == (it+1) % RecitationQueue.LIMIT)
        check(doubled.gapMs == if ((it+1) % 6236 == 0) 5000L else 0L)
    }
    check(runCatching { RecitationQueue(doubled.keys + "1:1") }.isFailure)
    val single = RecitationQueue(listOf("2:1"),setOf(0))
    single.each=2
    single.count=2
    check(single.advance(3) && single.gapMs==3000L)
    check(single.advance(3) && single.gapMs==5000L)
    check(single.advance(3) && single.gapMs==3000L)
    check(!single.advance(3) && single.gapMs==0L)
    val pause = RecitationGap()
    pause.start(5000L,100L)
    check(pause.pending && pause.remaining(1100L) == 4000L)
    pause.freeze(1100L)
    check(pause.remaining(7000L) == 4000L)
    pause.start(pause.remaining(7000L),7000L)
    check(pause.remaining(10999L) == 1L && pause.remaining(11000L) == 0L)
    pause.clear()
    check(!pause.pending && pause.remaining(0L) == 0L)
    pause.start(5000L,0L)
    pause.freeze(5001L)
    check(!pause.pending)
    println("PASS recitation repeat, bounds, infinite, skip, playlist boundaries and paused gap")
}
