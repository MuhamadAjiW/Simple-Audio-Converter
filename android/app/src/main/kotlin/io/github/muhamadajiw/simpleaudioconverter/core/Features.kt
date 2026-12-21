package io.github.muhamadajiw.simpleaudioconverter.core

import kotlin.math.ln
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.pow
import kotlin.math.sqrt

private fun applyFilters(filters: Array<DoubleArray>, power: DoubleArray, row: FloatArray, at: Int) {
    for (band in filters.indices) {
        val filter = filters[band]
        var sum = 0.0
        for (bin in filter.indices) sum += filter[bin] * power[bin]
        row[at + band] = sum.toFloat()
    }
}

/** whisper.log_mel_spectrogram(n_mels=128) of 16 kHz speech, what the speech tokenizer reads. */
fun tokenizerMel(samples: FloatArray): Frames {
    val nFft = 400
    val filters = slaneyFilters(16000, nFft, 128, 0.0, 8000.0)
    val padded = reflect(samples, nFft / 2)
    val total = 1 + (padded.size - nFft) / 160
    // Whisper drops the last frame.
    val count = total - 1
    val data = FloatArray(count * 128)
    val power = DoubleArray(nFft / 2 + 1)
    stft(padded, nFft, 160, hann(nFft, true)) { frame, re, im ->
        if (frame < count) {
            for (bin in power.indices) power[bin] = re[bin] * re[bin] + im[bin] * im[bin]
            applyFilters(filters, power, data, frame * 128)
        }
    }
    var top = Double.NEGATIVE_INFINITY
    for (i in data.indices) {
        val value = log10(max(data[i].toDouble(), 1e-10))
        data[i] = value.toFloat()
        if (value > top) top = value
    }
    for (i in data.indices) data[i] = ((max(data[i].toDouble(), top - 8) + 4) / 4).toFloat()
    return Frames(count, 128, data)
}

/**
 * matcha.utils.audio.mel_spectrogram of 24 kHz speech as Fun-CosyVoice3's feat_extractor sets it:
 * n_fft 1920, hop 480, 80 bands, fmin 0 and fmax null, so up to 12 kHz.
 */
fun voiceMel(samples: FloatArray): Frames {
    val nFft = 1920
    val hop = 480
    val filters = slaneyFilters(24000, nFft, 80, 0.0, 12000.0)
    val padded = reflect(samples, (nFft - hop) / 2)
    val magnitude = DoubleArray(nFft / 2 + 1)
    val rows = mutableListOf<FloatArray>()
    stft(padded, nFft, hop, hann(nFft, true)) { _, re, im ->
        for (bin in magnitude.indices) magnitude[bin] = sqrt(re[bin] * re[bin] + im[bin] * im[bin] + 1e-9)
        val row = FloatArray(80)
        applyFilters(filters, magnitude, row, 0)
        for (band in 0 until 80) row[band] = ln(max(row[band].toDouble(), 1e-5)).toFloat()
        rows.add(row)
    }
    val data = FloatArray(rows.size * 80)
    rows.forEachIndexed { frame, row -> row.copyInto(data, frame * 80) }
    return Frames(rows.size, 80, data)
}

/**
 * torchaudio.compliance.kaldi.fbank(num_mel_bins=80, dither=0) of 16 kHz speech, less its mean over
 * time, what CAM++ reads.
 */
fun speakerFbank(samples: FloatArray): Frames {
    val length = 400
    val shift = 160
    val nFft = 512
    val bands = 80
    val filters = kaldiFilters(16000, nFft, bands, 20.0, 8000.0)
    val window = hann(length, false).map { it.pow(0.85) }.toDoubleArray()
    val count = if (samples.size < length) 0 else 1 + (samples.size - length) / shift
    if (count == 0) throw IllegalArgumentException("The voice recording is too short")
    val fft = Fft(nFft)
    val frame = DoubleArray(nFft)
    val re = DoubleArray(nFft)
    val im = DoubleArray(nFft)
    val power = DoubleArray(nFft / 2)
    val data = FloatArray(count * bands)
    for (f in 0 until count) {
        val start = f * shift
        var mean = 0.0
        for (i in 0 until length) mean += samples[start + i]
        mean /= length
        for (i in 0 until length) frame[i] = samples[start + i] - mean
        for (i in length - 1 downTo 1) frame[i] = frame[i] - 0.97 * frame[i - 1]
        frame[0] = frame[0] * (1 - 0.97)
        for (i in 0 until length) frame[i] = frame[i] * window[i]
        fft.real(frame, re, im)
        for (bin in power.indices) power[bin] = re[bin] * re[bin] + im[bin] * im[bin]
        applyFilters(filters, power, data, f * bands)
        for (band in 0 until bands) {
            val at = f * bands + band
            data[at] = ln(max(data[at].toDouble(), 1.1920928955078125e-7)).toFloat()
        }
    }
    for (band in 0 until bands) {
        var mean = 0.0
        for (f in 0 until count) mean += data[f * bands + band]
        mean /= count
        for (f in 0 until count) data[f * bands + band] = (data[f * bands + band] - mean).toFloat()
    }
    return Frames(count, bands, data)
}
