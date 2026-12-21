package io.github.muhamadajiw.simpleaudioconverter.core

import java.io.File
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.sin

private const val RATE = 48000
private const val N_FFT = 2048
private const val HOP = 480
private const val BINS = N_FFT / 2 + 1
// 8 s windows peaked at 8.8 GB of memory on the CPU; 4 s windows peaked at 3.4 GB at the same speed.
private const val WINDOW = 4 * RATE
private const val OVERLAP = 1 * RATE

/** A radix-2 FFT in place, forward with sign -1 and inverse unscaled with sign +1. */
private object Radix2 {
    private val bits = Integer.numberOfTrailingZeros(N_FFT)
    private val rev = IntArray(N_FFT) { i -> Integer.reverse(i) ushr (32 - bits) }
    private val cos = DoubleArray(N_FFT / 2) { cos(2 * PI * it / N_FFT) }
    private val sin = DoubleArray(N_FFT / 2) { sin(2 * PI * it / N_FFT) }

    fun run(re: DoubleArray, im: DoubleArray, sign: Int) {
        for (i in 0 until N_FFT) {
            val j = rev[i]
            if (j > i) {
                re[i] = re[j].also { re[j] = re[i] }
                im[i] = im[j].also { im[j] = im[i] }
            }
        }
        var size = 2
        while (size <= N_FFT) {
            val half = size / 2
            val step = N_FFT / size
            for (start in 0 until N_FFT step size) {
                for (k in 0 until half) {
                    val c = cos[k * step]
                    val s = sign * sin[k * step]
                    val a = start + k
                    val b = a + half
                    val tr = re[b] * c - im[b] * s
                    val ti = re[b] * s + im[b] * c
                    re[b] = re[a] - tr
                    im[b] = im[a] - ti
                    re[a] = re[a] + tr
                    im[a] = im[a] + ti
                }
            }
            size *= 2
        }
    }
}

private val window = DoubleArray(N_FFT) { 0.5 - 0.5 * cos(2 * PI * it / N_FFT) }

/** torch.stft with center, reflect padding and a periodic Hann window, as [1, BINS, frames, 2]. */
private fun stft(x: FloatArray, from: Int, length: Int): Pair<FloatArray, Int> {
    val pad = N_FFT / 2
    val reflect = length > pad
    fun at(i: Int): Double {
        var j = i - pad
        if (j < 0) j = if (reflect) -j else -1 else if (j >= length) j = if (reflect) 2 * (length - 1) - j else -1
        return if (j < 0) 0.0 else x[from + j].toDouble()
    }
    val frames = 1 + length / HOP
    val data = FloatArray(BINS * frames * 2)
    val re = DoubleArray(N_FFT)
    val im = DoubleArray(N_FFT)
    for (t in 0 until frames) {
        for (i in 0 until N_FFT) {
            re[i] = at(t * HOP + i) * window[i]
            im[i] = 0.0
        }
        Radix2.run(re, im, -1)
        for (k in 0 until BINS) {
            data[(k * frames + t) * 2] = re[k].toFloat()
            data[(k * frames + t) * 2 + 1] = im[k].toFloat()
        }
    }
    return data to frames
}

/** torch.istft with center, cut to `length`. */
private fun istft(spec: FloatArray, frames: Int, length: Int): DoubleArray {
    val pad = N_FFT / 2
    val total = N_FFT + HOP * (frames - 1)
    val y = DoubleArray(total)
    val envelope = DoubleArray(total)
    val re = DoubleArray(N_FFT)
    val im = DoubleArray(N_FFT)
    for (t in 0 until frames) {
        for (k in 0 until BINS) {
            re[k] = spec[(k * frames + t) * 2].toDouble()
            im[k] = if (k == 0 || k == BINS - 1) 0.0 else spec[(k * frames + t) * 2 + 1].toDouble()
        }
        for (k in 1 until BINS - 1) {
            re[N_FFT - k] = re[k]
            im[N_FFT - k] = -im[k]
        }
        Radix2.run(re, im, 1)
        for (i in 0 until N_FFT) {
            y[t * HOP + i] += re[i] / N_FFT * window[i]
            envelope[t * HOP + i] += window[i] * window[i]
        }
    }
    val out = DoubleArray(length)
    var i = 0
    while (i < length && pad + i < total) {
        out[i] = (y[pad + i] / envelope[pad + i]).toFloat().toDouble()
        i++
    }
    return out
}

/** Where each window starts, the last one ending at the end. */
private fun starts(length: Int): List<Int> {
    if (length <= WINDOW) return listOf(0)
    val out = mutableListOf<Int>()
    var start = 0
    while (start < length - WINDOW) {
        out.add(start)
        start += WINDOW - OVERLAP
    }
    out.add(length - WINDOW)
    return out
}

/** The speech in a recording, at its own rate and length, without the noise and music around it. */
fun clean(input: Pcm, models: File, report: Report): FloatArray {
    val x = if (input.rate == RATE) input.samples else resample(input.samples, input.rate, RATE)
    val windows = starts(x.size)
    val out = DoubleArray(x.size)
    val weight = DoubleArray(x.size)
    report.progress(0.0, windows.size)
    withModel(File(models, "clean/voice_isolator.onnx"), report) { session ->
        for ((index, start) in windows.withIndex()) {
            val length = minOf(WINDOW, x.size - start)
            val (data, frames) = stft(x, start, length)
            val inputs = mapOf("spec" to floats(data, 1, BINS.toLong(), frames.toLong(), 2))
            val correction = session.call(report, inputs) { it.floats("correction").data }
            val voice = istft(correction, frames, length)
            // Linear fades across each overlap, the way the model's own enhance() joins its windows.
            val w = DoubleArray(length) { 1.0 }
            if (index > 0) {
                val fadeIn = windows[index - 1] + WINDOW - OVERLAP - start
                w.fill(0.0, 0, fadeIn)
                for (i in 0 until OVERLAP) w[fadeIn + i] = i.toDouble() / (OVERLAP - 1)
            }
            if (start + WINDOW < x.size) for (i in 0 until OVERLAP) w[WINDOW - OVERLAP + i] = 1 - i.toDouble() / (OVERLAP - 1)
            for (i in 0 until length) {
                out[start + i] += (x[start + i] + voice[i]) * w[i]
                weight[start + i] += w[i]
            }
            report.progress((index + 1).toDouble() / windows.size, windows.size)
        }
    }
    val speech = FloatArray(x.size) { (out[it] / max(weight[it], 1e-6)).toFloat() }
    if (input.rate == RATE) return speech
    val back = resample(speech, RATE, input.rate)
    return FloatArray(input.samples.size) { back.getOrElse(it) { 0f } }
}
