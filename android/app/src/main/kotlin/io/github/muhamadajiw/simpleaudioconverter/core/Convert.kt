package io.github.muhamadajiw.simpleaudioconverter.core

import ai.onnxruntime.OrtSession
import java.io.File
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.sqrt

const val CONVERT_RATE = 24000
private const val HEARD_RATE = 16000
// A longer sample copied some voices worse.
private const val VOICE_SECONDS = 10
// The span of one speech token, so a piece cut on it keeps its length in tokens.
private const val UNIT = HEARD_RATE * 40 / 1000
// Memory grows with the tokens of one piece.
private const val PIECE = HEARD_RATE * 20

/** The first seconds of the voice, raised so its peak is at least half of full scale. */
private fun voiceSample(voice: Pcm): FloatArray {
    val head = voice.samples.copyOf(minOf(voice.samples.size, VOICE_SECONDS * voice.rate))
    var peak = 0.0
    for (value in head) peak = max(peak, abs(value.toDouble()))
    val gain = max(1.0, 0.5 / max(peak, 0.001))
    return FloatArray(head.size) { (head[it] * gain).toFloat() }
}

/** 20 seconds at a time, each cut in the quietest half second of its last 5. */
private fun pieces(samples: FloatArray): List<FloatArray> {
    val out = mutableListOf<FloatArray>()
    var from = 0
    while (samples.size - from > PIECE) {
        val tailStart = PIECE - 5 * HEARD_RATE
        val levels = DoubleArray(5 * HEARD_RATE / UNIT) { unit ->
            var sum = 0.0
            for (i in 0 until UNIT) {
                val value = samples[from + tailStart + unit * UNIT + i].toDouble()
                sum += value * value
            }
            sqrt(sum / UNIT)
        }
        var best = 0
        var bestLevel = Double.POSITIVE_INFINITY
        for (start in 0..levels.size - 13) {
            var level = 0.0
            for (i in start until start + 13) level += levels[i]
            if (level < bestLevel) {
                best = start
                bestLevel = level
            }
        }
        val cut = tailStart + (best + 6) * UNIT
        out.add(samples.copyOfRange(from, from + cut))
        from += cut
    }
    if (from < samples.size) out.add(samples.copyOfRange(from, samples.size))
    return out
}

private fun tokenize(session: OrtSession, report: Report, samples: FloatArray): IntArray {
    val mel = tokenizerMel(samples)
    val feats = FloatArray(mel.data.size)
    for (frame in 0 until mel.count) {
        for (band in 0 until mel.width) feats[band * mel.count + frame] = mel.data[frame * mel.width + band]
    }
    val inputs = mapOf(
        "feats" to floats(feats, 1, mel.width.toLong(), mel.count.toLong()),
        "feats_length" to ints(intArrayOf(mel.count), 1),
    )
    return session.call(report, inputs) { it.ints("indices") }
}

/** Says the source again in the voice, keeping the source's words and timing. Returns 24 kHz audio. */
fun convert(source: Pcm, voice: Pcm, models: File, report: Report): FloatArray {
    val model = { name: String -> File(models, "cosyvoice/$name.onnx") }
    val sample = voiceSample(voice)
    val voiceHeard = resample(sample, voice.rate, HEARD_RATE)
    val voiceFull = resample(sample, voice.rate, CONVERT_RATE)
    val sourcePieces = pieces(resample(source.samples, source.rate, HEARD_RATE))
    val n = sourcePieces.size
    // Each piece passes three models and the voice two.
    val reached = { step: Int -> report.progress(step.toDouble() / (3 * n + 2), n) }

    // Each model is freed before the next loads, so only the largest is ever in memory.
    lateinit var voiceTokens: IntArray
    val sourceTokens = mutableListOf<IntArray>()
    withModel(model("speech_tokenizer_v3"), report) { session ->
        voiceTokens = tokenize(session, report, voiceHeard)
        reached(1)
        for (piece in sourcePieces) {
            sourceTokens.add(tokenize(session, report, piece))
            reached(1 + sourceTokens.size)
        }
    }
    if (sourceTokens.any { it.isEmpty() }) throw IllegalArgumentException("The source recording is too short")

    val embedding = withModel(model("campplus"), report) { session ->
        val fbank = speakerFbank(voiceHeard)
        val inputs = mapOf("input" to floats(fbank.data, 1, fbank.count.toLong(), fbank.width.toLong()))
        session.call(report, inputs) { it.floats("output").data }.also { reached(n + 2) }
    }

    val mel = voiceMel(voiceFull)
    // The flow expects two mel frames for each prompt token.
    val count = minOf(voiceTokens.size, mel.count / 2)
    if (count == 0) throw IllegalArgumentException("The voice recording is too short")
    val promptToken = voiceTokens.copyOf(count)
    val promptFeat = mel.data.copyOf(count * 2 * mel.width)

    val mels = withModel(model("flow"), report) { session ->
        sourceTokens.mapIndexed { index, tokens ->
            val inputs = mapOf(
                "token" to longs(LongArray(tokens.size) { tokens[it].toLong() }, 1, tokens.size.toLong()),
                "prompt_token" to ints(promptToken, 1, count.toLong()),
                "prompt_feat" to floats(promptFeat, 1, count * 2L, mel.width.toLong()),
                "embedding" to floats(embedding, 1, embedding.size.toLong()),
            )
            session.call(report, inputs) { it.floats("tts_mel") }.also { reached(n + 3 + index) }
        }
    }

    val speech = withModel(model("hift"), report) { session ->
        mels.mapIndexed { index, speechFeat ->
            val inputs = mapOf("speech_feat" to floats(speechFeat.data, *speechFeat.shape))
            session.call(report, inputs) { it.floats("generated_speech").data }.also { reached(2 * n + 3 + index) }
        }
    }

    val out = FloatArray(speech.sumOf { it.size })
    var at = 0
    for (part in speech) {
        part.copyInto(out, at)
        at += part.size
    }
    return out
}
