package com.embyv.mobilemedia

import android.app.Activity
import android.content.Context
import android.media.AudioManager
import android.provider.Settings
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

@InvokeArg
class ValueArgs {
    var value: Float = 1.0f
}

@TauriPlugin
class MobileMediaPlugin(private val activity: Activity) : Plugin(activity) {
    @Command
    fun getBrightness(invoke: Invoke) {
        activity.runOnUiThread {
            val lp = activity.window.attributes
            val current = if (lp.screenBrightness >= 0f) {
                lp.screenBrightness
            } else {
                try {
                    val sys = Settings.System.getInt(
                        activity.contentResolver,
                        Settings.System.SCREEN_BRIGHTNESS
                    )
                    (sys / 255f).coerceIn(0.05f, 1.0f)
                } catch (_: Exception) {
                    0.5f
                }
            }
            val ret = JSObject()
            ret.put("value", current)
            invoke.resolve(ret)
        }
    }

    @Command
    fun setBrightness(invoke: Invoke) {
        val args = invoke.parseArgs(ValueArgs::class.java)
        val clamped = args.value.coerceIn(0.05f, 1.0f)
        activity.runOnUiThread {
            val lp = activity.window.attributes
            lp.screenBrightness = clamped
            activity.window.attributes = lp
            val ret = JSObject()
            ret.put("value", clamped)
            invoke.resolve(ret)
        }
    }

    @Command
    fun getVolume(invoke: Invoke) {
        val audio = activity.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val maxVol = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
        val curVol = audio.getStreamVolume(AudioManager.STREAM_MUSIC)
        val ret = JSObject()
        ret.put("value", curVol.toFloat() / maxVol.toFloat())
        invoke.resolve(ret)
    }

    @Command
    fun setVolume(invoke: Invoke) {
        val args = invoke.parseArgs(ValueArgs::class.java)
        val clamped = args.value.coerceIn(0.0f, 1.0f)
        val audio = activity.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val maxVol = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
        val target = Math.round(clamped * maxVol).coerceIn(0, maxVol)
        audio.setStreamVolume(AudioManager.STREAM_MUSIC, target, 0)
        val ret = JSObject()
        ret.put("value", target.toFloat() / maxVol.toFloat())
        invoke.resolve(ret)
    }
}
