package io.github.muhamadajiw.simpleaudioconverter.core

import kotlin.math.PI
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

/** Feature rows, one per frame, stored frame after frame. */
class Frames(val count: Int, val width: Int, val data: FloatArray)

/** A discrete Fourier transform of any length, by mixed-radix Cooley-Tukey. */
class Fft(val size: Int) {
    private val factors = mutableListOf<Int>()
    private val cos = DoubleArray(size) { cos(2 * PI * it / size) }
    private val sin = DoubleArray(size) { sin(2 * PI * it / size) }
    private val sumRe: DoubleArray
    private val sumIm: DoubleArray
    private val zeros = DoubleArray(size)

    init {
        var rest = size
        var factor = 2
        while (rest > 1) {
            if (rest % factor == 0) {
                factors.add(factor)
                rest /= factor
            } else factor++
        }
        val widest = max(1, factors.maxOrNull() ?: 1)
        sumRe = DoubleArray(widest)
        sumIm = DoubleArray(widest)
    }

    /** Writes the transform of a real signal of `size` samples. */
    fun real(input: DoubleArray, re: DoubleArray, im: DoubleArray) = step(size, input, zeros, 0, 1, re, im, 0, 0)

    private fun step(
        n: Int,
        inRe: DoubleArray,
        inIm: DoubleArray,
        from: Int,
        stride: Int,
        re: DoubleArray,
        im: DoubleArray,
        to: Int,
        level: Int,
    ) {
        if (n == 1) {
            re[to] = inRe.getOrElse(from) { 0.0 }
            im[to] = inIm.getOrElse(from) { 0.0 }
            return
        }
        val radix = factors.getOrElse(level) { n }
        val span = n / radix
        for (r in 0 until radix) step(span, inRe, inIm, from + r * stride, stride * radix, re, im, to + r * span, level + 1)
        val twiddle = size / n
        val turn = size / radix
        for (k in 0 until span) {
            for (r in 0 until radix) {
                val at = to + r * span + k
                val w = (r.toLong() * k * twiddle % size).toInt()
                val c = cos[w]
                val s = sin[w]
                sumRe[r] = re[at] * c + im[at] * s
                sumIm[r] = im[at] * c - re[at] * s
            }
            for (q in 0 until radix) {
                var outRe = 0.0
                var outIm = 0.0
                for (r in 0 until radix) {
                    val w = (r.toLong() * q * turn % size).toInt()
                    val c = cos[w]
                    val s = sin[w]
                    outRe += sumRe[r] * c + sumIm[r] * s
                    outIm += sumIm[r] * c - sumRe[r] * s
                }
                re[to + k + span * q] = outRe
                im[to + k + span * q] = outIm
            }
        }
    }
}

/** A Hann window; periodic as torch.hann_window makes it, symmetric as Kaldi's Povey window starts. */
fun hann(length: Int, periodic: Boolean): DoubleArray {
    val denominator = if (periodic) length else length - 1
    return DoubleArray(length) { 0.5 - 0.5 * cos(2 * PI * it / denominator) }
}

/** Mirrors `pad` samples onto each end, leaving out the edge sample, as torch's reflect padding does. */
fun reflect(samples: FloatArray, pad: Int): FloatArray {
    if (samples.size <= pad) throw IllegalArgumentException("The recording is too short")
    val out = FloatArray(samples.size + 2 * pad)
    samples.copyInto(out, pad)
    for (i in 0 until pad) {
        out[pad - 1 - i] = samples[i + 1]
        out[pad + samples.size + i] = samples[samples.size - 2 - i]
    }
    return out
}

/** Runs `each` on the spectrum of every frame, as torch.stft with center off. */
fun stft(samples: FloatArray, nFft: Int, hop: Int, window: DoubleArray, each: (Int, DoubleArray, DoubleArray) -> Unit): Int {
    val count = if (samples.size < window.size) 0 else 1 + (samples.size - window.size) / hop
    val fft = Fft(nFft)
    val frame = DoubleArray(nFft)
    val re = DoubleArray(nFft)
    val im = DoubleArray(nFft)
    for (f in 0 until count) {
        val start = f * hop
        for (i in window.indices) frame[i] = samples[start + i] * window[i]
        fft.real(frame, re, im)
        each(f, re, im)
    }
    return count
}

private const val SLANEY_STEP = 200.0 / 3
private val slaneyLogStep = ln(6.4) / 27

private fun slaneyMel(hz: Double) = if (hz >= 1000) 15 + ln(hz / 1000) / slaneyLogStep else hz / SLANEY_STEP

private fun slaneyHz(mel: Double) = if (mel >= 15) 1000 * exp(slaneyLogStep * (mel - 15)) else mel * SLANEY_STEP

/** librosa.filters.mel with its defaults: Slaney's mel scale and area normalization. Rows are bands. */
fun slaneyFilters(rate: Int, nFft: Int, bands: Int, fmin: Double, fmax: Double): Array<DoubleArray> {
    val bins = nFft / 2 + 1
    val low = slaneyMel(fmin)
    val high = slaneyMel(fmax)
    val edges = DoubleArray(bands + 2) { slaneyHz(low + (high - low) * it / (bands + 1)) }
    return Array(bands) { band ->
        val left = edges[band]
        val center = edges[band + 1]
        val right = edges[band + 2]
        val norm = 2 / (right - left)
        DoubleArray(bins) { bin ->
            val hz = bin.toDouble() * rate / nFft
            val weight = min((hz - left) / (center - left), (right - hz) / (right - center))
            max(0.0, weight) * norm
        }
    }
}

private fun kaldiMel(hz: Double) = 1127 * ln(1 + hz / 700)

/** torchaudio.compliance.kaldi.get_mel_banks without warping. Rows are bands over nFft / 2 bins. */
fun kaldiFilters(rate: Int, nFft: Int, bands: Int, fmin: Double, fmax: Double): Array<DoubleArray> {
    val low = kaldiMel(fmin)
    val delta = (kaldiMel(fmax) - low) / (bands + 1)
    return Array(bands) { band ->
        val left = low + band * delta
        val center = left + delta
        val right = center + delta
        DoubleArray(nFft / 2) { bin ->
            val mel = kaldiMel(bin.toDouble() * rate / nFft)
            max(0.0, min((mel - left) / (center - left), (right - mel) / (right - center)))
        }
    }
}

private tailrec fun gcd(a: Int, b: Int): Int = if (b == 0) a else gcd(b, a % b)

/** torchaudio.functional.resample with its defaults: a Hann-windowed sinc, 6 zero crossings, rolloff 0.99. */
fun resample(samples: FloatArray, from: Int, to: Int): FloatArray {
    if (from == to) return samples.copyOf()
    val divisor = gcd(from, to)
    val orig = from / divisor
    val next = to / divisor
    val zeros = 6
    val base = min(orig, next) * 0.99
    val width = ceil(zeros * orig / base).toInt()
    val taps = 2 * width + orig
    val kernels = Array(next) { phase ->
        DoubleArray(taps) { tap ->
            var t = (-phase.toDouble() / next + (tap - width).toDouble() / orig) * base
            t = max(-zeros.toDouble(), min(zeros.toDouble(), t))
            val window = cos(t * PI / zeros / 2).let { it * it }
            t *= PI
            (if (t == 0.0) 1.0 else sin(t) / t) * window * (base / orig)
        }
    }
    val length = ceil(next.toDouble() * samples.size / orig).toInt()
    val out = FloatArray(length)
    for (i in 0 until length) {
        val kernel = kernels[i % next]
        val start = (i / next) * orig - width
        var sum = 0.0
        for (tap in 0 until taps) {
            val at = start + tap
            if (at >= 0 && at < samples.size) sum += samples[at] * kernel[tap]
        }
        out[i] = sum.toFloat()
    }
    return out
}
