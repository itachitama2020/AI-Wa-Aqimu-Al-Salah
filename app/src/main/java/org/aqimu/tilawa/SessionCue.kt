package org.aqimu.tilawa

import android.content.Context
import android.media.AudioManager
import android.media.ToneGenerator
import android.os.VibrationEffect
import android.os.Vibrator
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** Short local feedback, serialized so a quick restart cannot capture the previous end cue. */
internal class SessionCue(private val context: Context) {
    private val lock = Mutex()

    @Suppress("DEPRECATION") // The default vibrator service is supported from API 26.
    suspend fun play(sound: Boolean): Unit = lock.withLock {
        try {
            if (sound) {
                val audio = context.getSystemService(AudioManager::class.java)
                if (audio.ringerMode != AudioManager.RINGER_MODE_NORMAL ||
                    audio.getStreamVolume(AudioManager.STREAM_NOTIFICATION) == 0) return@withLock
                withContext(Dispatchers.IO) {
                    val tone = ToneGenerator(AudioManager.STREAM_NOTIFICATION, 24)
                    try {
                        if (tone.startTone(ToneGenerator.TONE_PROP_BEEP, 55)) delay(110)
                    } finally {
                        tone.release()
                    }
                }
            } else {
                val motor = context.getSystemService(Vibrator::class.java)
                if (motor.hasVibrator()) {
                    motor.vibrate(VibrationEffect.createOneShot(28, 85))
                    delay(45)
                }
            }
        } catch (cancel: CancellationException) {
            throw cancel
        } catch (_: RuntimeException) {
            // Unavailable hardware or restricted notification audio must never block recitation.
        }
    }
}
