package org.aqimu.tilawa

import java.io.DataInputStream
import java.io.InputStream
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/** Timestamp boundaries mapped to exact MPEG frames in one particular recording.
 * The APK pins byte ranges, never accepts timing data from a server or the WebView.
 * A changed recording fails closed rather than playing a neighbouring ayah.
 */
internal class RecitationClip private constructor(
    val total:Int, val offset:Int, val end:Int, private val signature: ByteArray
) {
    companion object {
        fun read(index: InputStream, key:String, queue:List<String>, at:Int):RecitationClip {
            val chapter=key.substringBefore(':').toInt()
            val verse=key.substringAfter(':').toInt()
            require(chapter in 1..114 && verse in 1..286)
            val stream=DataInputStream(index)
            fun skip(n:Int){require(stream.skipBytes(n)==n)}
            skip((chapter-1)*4)
            val start=stream.readInt()
            skip(start-chapter*4)
            val total=stream.readInt()
            val count=stream.readInt()
            require(verse<=count)
            // Entry zero includes the opening invocation for full-surah playback.
            val whole=verse==1 && queue.size-at>=count &&
                (1..count).all { queue[at+it-1]=="$chapter:$it" }
            skip(if (whole) 0 else verse*24)
            val offset=stream.readInt()
            val end=stream.readInt()
            require(offset>=0 && end<=total && end-offset in 256..8*1024*1024)
            val signature=ByteArray(16)
            stream.readFully(signature)
            return RecitationClip(total,offset,end,signature)
        }
    }

    fun load(path:String, current:()->Boolean): ByteArray {
        check(current())
        val data=ByteArray(end-offset)
        if(path.startsWith("/")){
            RandomAccessFile(path,"r").use {
                check(it.length()==total.toLong())
                it.seek(offset.toLong())
                it.readFully(data)
            }
        } else {
            require(path.startsWith("https://"))
            val conn=URL(path).openConnection() as HttpURLConnection
            try {
                conn.connectTimeout=5000
                conn.readTimeout=8000
                conn.setRequestProperty("Accept-Encoding","identity")
                conn.setRequestProperty("Range","bytes=$offset-" + (end-1))
                check(conn.responseCode==206 && conn.url.protocol=="https")
                check(conn.getHeaderField("Content-Range")=="bytes $offset-" + (end-1) + "/$total")
                conn.inputStream.use { input ->
                    var position=0
                    while(position<data.size){
                        check(current())
                        val count=input.read(data,position,data.size-position)
                        check(count>0)
                        position+=count
                    }
                }
            } finally { conn.disconnect() }
        }
        check(current() && MessageDigest.getInstance("SHA-256").digest(data).copyOf(16).contentEquals(signature))
        return data
    }
}
