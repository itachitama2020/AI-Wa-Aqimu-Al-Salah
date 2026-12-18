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
    println("PASS recitation repeat, bounds, infinite, skip")
}
