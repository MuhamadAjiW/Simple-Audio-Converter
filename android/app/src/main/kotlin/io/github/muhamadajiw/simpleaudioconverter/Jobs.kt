package io.github.muhamadajiw.simpleaudioconverter

import io.github.muhamadajiw.simpleaudioconverter.core.CONVERT_RATE
import io.github.muhamadajiw.simpleaudioconverter.core.Cancelled
import io.github.muhamadajiw.simpleaudioconverter.core.Pcm
import io.github.muhamadajiw.simpleaudioconverter.core.Report
import io.github.muhamadajiw.simpleaudioconverter.core.clean
import io.github.muhamadajiw.simpleaudioconverter.core.convert
import io.github.muhamadajiw.simpleaudioconverter.core.paragraphsOf
import io.github.muhamadajiw.simpleaudioconverter.core.readWav
import io.github.muhamadajiw.simpleaudioconverter.core.writeWav
import org.json.JSONObject
import java.io.File
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin

/** A job as the page sends it, with each sound as the bytes of a WAV file. */
sealed interface Upload {
    class Speak(val text: String, val voice: ByteArray?, val settings: Settings) : Upload
    class Convert(val source: ByteArray, val voice: ByteArray) : Upload
    class Clean(val source: ByteArray) : Upload
}

sealed interface Outcome {
    class Done(val wav: ByteArray, val device: String?, val marks: List<Double>) : Outcome
    data object Busy : Outcome
    data object Cancelled : Outcome
    class Failed(val message: String) : Outcome
}

/** What a running job has done, as the page shows it. */
private class Progress {
    @Volatile var device: String? = null
    @Volatile var steps = 0
    @Volatile var done = 0.0
    @Volatile var now: String? = null
}

/** Runs one job at a time; a job asked for while another runs is refused. */
class Jobs(private val models: File, private val programs: File, private val scratch: File) {
    private class Running(val progress: Progress, val cancel: () -> Unit)

    @Volatile private var running: Running? = null

    fun progress(): String {
        val progress = running?.progress ?: return "null"
        return JSONObject()
            .put("device", progress.device ?: JSONObject.NULL)
            .put("steps", progress.steps)
            .put("done", progress.done)
            .put("now", progress.now ?: JSONObject.NULL)
            .toString()
    }

    /** Stops the running job, so no program outlives the app. */
    fun stop() = running?.cancel?.invoke()

    fun run(upload: Upload, onClose: (() -> Unit) -> Unit): Outcome {
        val progress = Progress()
        val cancelled = java.util.concurrent.atomic.AtomicBoolean(false)
        var process: Process? = null
        val report = object : Report() {
            override fun device(name: String) {
                progress.device = name
            }

            override fun progress(share: Double, pieces: Int) {
                progress.steps = pieces
                progress.done = share * pieces
            }
        }
        val cancel = {
            cancelled.set(true)
            report.cancel()
            process?.destroy()
        }
        synchronized(this) {
            if (running != null) return Outcome.Busy
            running = Running(progress, { cancel() })
        }
        onClose { cancel() }
        val tmp = File(scratch, "job-${System.nanoTime()}").apply { mkdirs() }
        try {
            return when (upload) {
                is Upload.Convert -> {
                    val samples = convert(readWav(upload.source), readWav(upload.voice), models, report)
                    Outcome.Done(writeWav(Pcm(CONVERT_RATE, samples)), progress.device, emptyList())
                }
                is Upload.Clean -> {
                    val input = readWav(upload.source)
                    Outcome.Done(writeWav(Pcm(input.rate, clean(input, models, report))), progress.device, emptyList())
                }
                is Upload.Speak -> speak(upload, tmp, progress, cancelled) { process = it }
            }
        } catch (_: Cancelled) {
            return Outcome.Cancelled
        } catch (error: Throwable) {
            if (cancelled.get()) return Outcome.Cancelled
            return Outcome.Failed((error.message ?: error.toString()).lineSequence().first())
        } finally {
            tmp.deleteRecursively()
            running = null
        }
    }

    private fun speak(
        job: Upload.Speak,
        tmp: File,
        progress: Progress,
        cancelled: java.util.concurrent.atomic.AtomicBoolean,
        started: (Process) -> Unit,
    ): Outcome {
        val settings = job.settings
        val paragraphs = paragraphsOf(job.text)
        if (paragraphs.isEmpty()) throw IllegalArgumentException("No text to read")
        if (settings.voice == "sample" && job.voice == null) throw IllegalArgumentException("No voice sample")

        // The command reads one part per line, and an empty line as a pause between paragraphs.
        val style = if (settings.description.isNotEmpty()) "(${settings.description}) " else ""
        val textFile = File(tmp, "text.txt")
        textFile.writeText(paragraphs.joinToString("\n\n") { parts -> parts.joinToString("\n") { style + it } } + "\n")

        val voiceArgs = mutableListOf<String>()
        if (settings.voice == "sample" && job.voice != null) {
            val voice = readWav(job.voice)
            val head = Pcm(voice.rate, voice.samples.copyOf(min(voice.samples.size, VOICE_SECONDS * voice.rate)))
            val voiceFile = File(tmp, "voice.wav")
            voiceFile.writeBytes(writeWav(Pcm(VOICE_RATE, resample(head, VOICE_RATE))))
            voiceArgs += listOf("-r", voiceFile.path)
        }

        val out = File(tmp, "out.wav")
        val argv = listOf(
            File(programs, "libvoxcpm2cli.so").path,
            "--text-file", textFile.path,
        ) + voiceArgs + listOf(
            "-o", out.path,
            "--cfg", number(settings.guidance),
            "--timesteps", settings.steps.toString(),
            "--seed", settings.seed.toString(),
            "--pause", number(settings.pause),
            "--threads", max(1, Runtime.getRuntime().availableProcessors() / 2).toString(),
            File(models, "voxcpm2/base.gguf").path,
            File(models, "voxcpm2/acoustic.gguf").path,
        )
        val launches = when (settings.device) {
            "cpu" -> listOf(argv + "--cpu")
            "gpu" -> listOf(argv + "--no-cpu-retry")
            // The command retries a failed GPU run itself; this covers a driver that kills the process.
            else -> listOf(argv, argv + "--cpu")
        }
        val watch = SpeakWatch(paragraphs, settings.pause, progress)
        var failure = ""
        for (launch in launches) {
            if (cancelled.get()) return Outcome.Cancelled
            val builder = ProcessBuilder(launch).directory(tmp).redirectErrorStream(true)
            // The phone's own libOpenCL.so lives in /vendor/lib64.
            builder.environment()["LD_LIBRARY_PATH"] = "${programs.path}:/vendor/lib64"
            val process = builder.start()
            started(process)
            if (cancelled.get()) process.destroy()
            val tail = ArrayDeque<String>()
            process.inputStream.bufferedReader().useLines { lines ->
                for (line in lines) {
                    if (line.isBlank() || watch.read(line)) continue
                    tail.addLast(line)
                    if (tail.size > 12) tail.removeFirst()
                }
            }
            val code = process.waitFor()
            if (cancelled.get()) return Outcome.Cancelled
            if (code == 0) return Outcome.Done(out.readBytes(), progress.device, watch.marks())
            failure = tail.joinToString("\n").ifBlank { "Stopped with exit code $code" }
        }
        return Outcome.Failed(failure)
    }

    // JavaScript's String(2) is "2", not "2.0".
    private fun number(value: Double) = if (value % 1.0 == 0.0) value.toLong().toString() else value.toString()

    companion object {
        /** The voice encoder's rate. The runtime would resample linearly, which aliases. */
        private const val VOICE_RATE = 16000
        private const val VOICE_SECONDS = 10
    }
}

/** Follows the command's log: the device it loads, then one line per part with the part's length. */
private class SpeakWatch(private val paragraphs: List<List<String>>, private val pause: Double, private val progress: Progress) {
    private val parts = paragraphs.flatten()
    // The parts that open a paragraph after the first, which the command delays by a pause.
    private val opens = mutableSetOf<Int>()
    private val lengths = mutableListOf<Double>()
    private val apis = mapOf("GPUOpenCL" to "OpenCL")

    init {
        var first = 0
        for (paragraph in paragraphs) {
            if (first > 0) opens.add(first)
            first += paragraph.size
        }
        progress.steps = parts.size
        progress.now = parts.firstOrNull()
    }

    fun read(line: String): Boolean {
        val backend = Regex("^\\s*Backend:\\s+(GPU|CPU)").find(line)
        // A GPU run that failed starts again on the CPU, from the first part.
        if (backend != null) {
            lengths.clear()
            progress.device = if (backend.groupValues[1] == "CPU") "CPU" else null
            progress.done = 0.0
            progress.now = parts.firstOrNull()
            return false
        }
        val gpu = Regex("using device (\\S+) \\((.+?)\\)").find(line)
        if (gpu != null) {
            val id = gpu.groupValues[1].replace(Regex("\\d+$"), "")
            progress.device = "${gpu.groupValues[2]} · ${apis[id] ?: id}"
            return false
        }
        val part = Regex("^Part: .*?([\\d.]+)s\\s*$").find(line) ?: return false
        lengths.add(part.groupValues[1].toDouble())
        if (progress.device == null) progress.device = "CPU"
        progress.done = lengths.size.toDouble()
        progress.now = parts.getOrNull(lengths.size)
        return true
    }

    fun marks(): List<Double> {
        var at = 0.0
        return lengths.mapIndexed { index, length ->
            if (index in opens) at += pause
            val start = at
            at += length
            start
        }
    }
}

/** Windowed-sinc resampling, low-passed below the lower of the two Nyquist frequencies. */
private fun resample(pcm: Pcm, to: Int): FloatArray {
    if (pcm.rate == to) return pcm.samples.copyOf()
    val samples = pcm.samples
    val ratio = to.toDouble() / pcm.rate
    val cutoff = min(1.0, ratio)
    val zeros = 16
    val reach = zeros / cutoff
    val out = FloatArray((samples.size * ratio).toInt())
    for (i in out.indices) {
        val center = i / ratio
        val last = min(samples.size - 1, kotlin.math.floor(center + reach).toInt())
        var sum = 0.0
        var weights = 0.0
        for (j in max(0, kotlin.math.ceil(center - reach).toInt())..last) {
            val x = (j - center) * cutoff
            val weight = sinc(x) * (0.5 + 0.5 * cos(PI * x / zeros))
            sum += weight * samples[j]
            weights += weight
        }
        out[i] = if (weights == 0.0) 0f else (sum / weights).toFloat()
    }
    return out
}

private fun sinc(x: Double) = if (x == 0.0) 1.0 else sin(PI * x) / (PI * x)
