package io.github.muhamadajiw.simpleaudioconverter

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import kotlin.concurrent.thread

/** A model file the app needs, pinned to one upload by its address, hash and size. */
class Model(val path: String, val url: String, val sha256: String, val size: Long)

/** A download whose hash did not match, so its part was deleted. */
class Damaged(message: String) : Exception(message)

/** Downloads the pinned models into place one at a time, as the setup screen polls it. */
class Setup(private val dir: File, pinned: String) {
    val models: List<Model> = JSONArray(pinned).let { list ->
        (0 until list.length()).map { list.getJSONObject(it) }.map {
            Model(it.getString("path"), it.getString("url"), it.getString("sha256"), it.getLong("size"))
        }
    }

    private sealed interface Run {
        data object Idle : Run
        class Downloading(val path: String, @Volatile var have: Long, val already: Long, val since: Long) : Run
        class Failed(val path: String, val message: String, val kept: Boolean) : Run
    }

    @Volatile private var run: Run = Run.Idle
    @Volatile private var running = false

    fun file(model: Model) = File(dir, model.path)

    /** A model is in place once its file has the pinned size. */
    private fun placed(model: Model) = file(model).length() == model.size

    private fun have(model: Model): Long =
        if (placed(model)) model.size else minOf(File(dir, "${model.path}.part").length(), model.size)

    fun done() = run !is Run.Downloading && models.all(::placed)

    /** Where the download stands, as the page reads it. */
    fun state(): String {
        if (done()) return JSONObject().put("kind", "done").toString()
        val current = run
        val files = JSONArray()
        var total = 0L
        for (model in models) {
            val bytes = if (current is Run.Downloading && current.path == model.path) current.have else have(model)
            total += bytes
            files.put(JSONObject().put("path", model.path).put("size", model.size).put("have", bytes))
        }
        val state = JSONObject().put("files", files)
        when (current) {
            Run.Idle -> state.put("kind", "idle")
            is Run.Failed -> state.put("kind", "failed").put("path", current.path).put("message", current.message).put("kept", current.kept)
            is Run.Downloading -> {
                val seconds = (System.nanoTime() - current.since) / 1e9
                val speed = maxOf(0L, total - current.already) / seconds
                state.put("kind", "downloading").put("path", current.path).put("already", current.already).put("speed", speed)
            }
        }
        return state.toString()
    }

    /** Starts downloading the missing models one at a time, unless a download already runs. */
    @Synchronized
    fun start() {
        if (running) return
        running = true
        run = Run.Idle
        thread(isDaemon = true, name = "setup") {
            try {
                download()
            } finally {
                running = false
            }
        }
    }

    private fun download() {
        val already = models.sumOf(::have)
        val since = System.nanoTime()
        for (model in models) {
            if (placed(model)) continue
            val current = Run.Downloading(model.path, have(model), already, since)
            run = current
            try {
                fetch(model) { current.have = it }
            } catch (error: Exception) {
                run = Run.Failed(model.path, error.message ?: error.toString(), error !is Damaged)
                return
            }
        }
        run = Run.Idle
    }

    /** Downloads a model into place, carrying on from its part, checks its hash, and reports the bytes on disk as they grow. */
    private fun fetch(model: Model, report: (Long) -> Unit) {
        val target = file(model)
        val part = File(dir, "${model.path}.part")
        val host = URL(model.url).host
        val lost = { IOException("$host could not be reached. Check the internet connection.") }
        target.parentFile?.mkdirs()
        if (part.length() > model.size) part.delete()
        var bytes = part.length()
        val hash = MessageDigest.getInstance("SHA-256")
        if (bytes > 0) part.inputStream().use { stream -> stream.copyTo(DigestSink(hash)) }
        report(bytes)
        if (bytes < model.size) {
            val connection = try {
                (URL(model.url).openConnection() as HttpURLConnection).apply {
                    // A connection that sends nothing for this long counts as lost.
                    connectTimeout = 30_000
                    readTimeout = 30_000
                    if (bytes > 0) setRequestProperty("Range", "bytes=$bytes-")
                    connect()
                }
            } catch (_: IOException) {
                throw lost()
            }
            try {
                val status = try {
                    connection.responseCode
                } catch (_: IOException) {
                    throw lost()
                }
                if (status !in 200..299) throw IOException("$host answered $status.")
                // A server that ignores the range sends the whole file again.
                val whole = status != 206
                if (whole) {
                    bytes = 0
                    hash.reset()
                }
                val buffer = ByteArray(1 shl 16)
                connection.inputStream.use { input ->
                    FileOutputStream(part, !whole).use { output ->
                        while (true) {
                            val count = try {
                                input.read(buffer)
                            } catch (_: IOException) {
                                throw lost()
                            }
                            if (count < 0) break
                            hash.update(buffer, 0, count)
                            output.write(buffer, 0, count)
                            bytes += count
                            report(bytes)
                        }
                    }
                }
            } finally {
                connection.disconnect()
            }
            if (bytes < model.size) throw lost()
        }
        val digest = hash.digest().joinToString("") { "%02x".format(it) }
        if (digest != model.sha256) {
            part.delete()
            throw Damaged("${model.path} arrived damaged and was deleted. Retry downloads it again.")
        }
        if (!part.renameTo(target)) throw IOException("${model.path} could not be put in place.")
    }

    private class DigestSink(private val hash: MessageDigest) : java.io.OutputStream() {
        override fun write(b: Int) = hash.update(b.toByte())
        override fun write(b: ByteArray, off: Int, len: Int) = hash.update(b, off, len)
    }
}
