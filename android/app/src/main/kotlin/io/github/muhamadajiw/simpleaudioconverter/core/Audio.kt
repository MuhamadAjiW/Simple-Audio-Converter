package io.github.muhamadajiw.simpleaudioconverter.core

import java.nio.ByteBuffer
import java.nio.ByteOrder

/** Mono sound, samples between -1 and 1. */
class Pcm(val rate: Int, val samples: FloatArray)

/** Reads a WAV file of 16-bit, 24-bit, 32-bit integer or 32-bit float samples, mixed to mono. */
fun readWav(bytes: ByteArray): Pcm {
    val view = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
    fun text(at: Int) = String(bytes, at, 4, Charsets.ISO_8859_1)
    require(bytes.size >= 12 && text(0) == "RIFF" && text(8) == "WAVE") { "Not a WAV file" }
    var format: Format? = null
    var at = 12L
    while (at + 8 <= bytes.size) {
        val id = text(at.toInt())
        val size = view.getInt(at.toInt() + 4).toLong() and 0xffffffffL
        val body = at.toInt() + 8
        if (id == "fmt ") {
            var code = view.getShort(body).toInt() and 0xffff
            // WAVE_FORMAT_EXTENSIBLE keeps the real format in its sub-format GUID.
            if (code == 0xfffe) code = view.getShort(body + 24).toInt() and 0xffff
            format = Format(
                code,
                view.getShort(body + 2).toInt() and 0xffff,
                view.getInt(body + 4),
                view.getShort(body + 14).toInt() and 0xffff,
            )
        } else if (id == "data") {
            val found = format ?: throw IllegalArgumentException("WAV data before its format")
            val end = minOf(body + size, bytes.size.toLong()).toInt()
            return Pcm(found.rate, decode(view, body, end, found))
        }
        at = body + size + size % 2
    }
    throw IllegalArgumentException("WAV file has no data")
}

private class Format(val code: Int, val channels: Int, val rate: Int, val bits: Int)

private fun decode(view: ByteBuffer, start: Int, end: Int, format: Format): FloatArray {
    val read: (Int) -> Float = when ("${format.code}/${format.bits}") {
        "1/16" -> { at -> view.getShort(at) / 32768f }
        "1/24" -> { at ->
            val value = (view.get(at).toInt() and 0xff) or ((view.get(at + 1).toInt() and 0xff) shl 8) or (view.get(at + 2).toInt() shl 16)
            value / 8388608f
        }
        "1/32" -> { at -> (view.getInt(at) / 2147483648.0).toFloat() }
        "3/32" -> { at -> view.getFloat(at) }
        else -> throw IllegalArgumentException("Unsupported WAV format ${format.code} with ${format.bits} bits")
    }
    require(format.channels > 0) { "WAV file has no channels" }
    val width = format.bits / 8
    val frames = (end - start) / (width * format.channels)
    val samples = FloatArray(frames)
    for (frame in 0 until frames) {
        var sum = 0f
        for (channel in 0 until format.channels) sum += read(start + (frame * format.channels + channel) * width)
        samples[frame] = sum / format.channels
    }
    return samples
}

/** Writes 16-bit mono WAV. */
fun writeWav(pcm: Pcm): ByteArray {
    val samples = pcm.samples
    val bytes = ByteBuffer.allocate(44 + samples.size * 2).order(ByteOrder.LITTLE_ENDIAN)
    bytes.put("RIFF".toByteArray()).putInt(36 + samples.size * 2).put("WAVE".toByteArray())
    bytes.put("fmt ".toByteArray()).putInt(16).putShort(1).putShort(1).putInt(pcm.rate).putInt(pcm.rate * 2)
    bytes.putShort(2).putShort(16)
    bytes.put("data".toByteArray()).putInt(samples.size * 2)
    for (sample in samples) bytes.putShort(Math.round(sample.coerceIn(-1f, 1f) * 32767f).toShort())
    return bytes.array()
}
