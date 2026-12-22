package io.github.muhamadajiw.simpleaudioconverter

import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.MediaStore
import io.github.muhamadajiw.simpleaudioconverter.core.readWav
import org.json.JSONObject
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import java.security.MessageDigest

/** The page's API on the phone, the same routes the desktop app serves. */
class Server(private val context: Context, private val events: Events) {
    interface Events {
        fun quit()
        fun saved(name: String)
        fun notSaved(name: String)
    }

    private class BadRequest(message: String) : Exception(message)

    private val models = File(context.filesDir, "models")
    private val settingsFile = File(context.filesDir, "settings.json")
    private val termsFile = File(context.filesDir, "accepted-terms")
    private val license = asset("LICENSE").decodeToString()
    private val notice = asset("NOTICE").decodeToString()
    // A change to either text asks the person to accept again.
    private val digest = MessageDigest.getInstance("SHA-256").run {
        update(license.toByteArray())
        update(notice.toByteArray())
        digest().joinToString("") { "%02x".format(it) }
    }
    private val setup = Setup(models, asset("models.json").decodeToString())
    private val updater = Updater(context)
    private val jobs = Jobs(models, File(context.applicationInfo.nativeLibraryDir), context.cacheDir)
    private val http = HttpServer(::handle)

    val url: String get() = "http://127.0.0.1:${http.port}/"

    fun start() = http.start()

    fun stop() = jobs.stop()

    private fun asset(name: String): ByteArray = context.assets.open(name).use { it.readBytes() }

    private fun accepted() = termsFile.exists() && termsFile.readText().trim() == digest

    /** Whether a request came from this app's own page: sent to this address, and from no other site. */
    private fun trusted(request: Request): Boolean {
        val hosts = listOf("127.0.0.1:${http.port}", "localhost:${http.port}")
        val origin = request.headers["origin"]
        return request.headers["host"] in hosts && (origin == null || hosts.any { origin == "http://$it" })
    }

    private fun handle(request: Request): Response {
        // A page on another site, or a name pointed at this address, can't drive the app.
        if (request.path.startsWith("/api/") && !trusted(request)) return Response.text(403, "Only the app's own page can use this")
        val route = "${request.method} ${request.path}"
        return when {
            route == "POST /api/speak" -> job(request) { speak(it) }
            route == "POST /api/convert" -> job(request) { Upload.Convert(wav(it, "source"), wav(it, "voice")) }
            route == "POST /api/clean" -> job(request) { Upload.Clean(wav(it, "source")) }
            route == "GET /api/progress" -> Response.json(jobs.progress())
            route == "GET /api/setup" -> Response.json(setup.state())
            route == "POST /api/setup" -> {
                if (!accepted()) return Response.text(403, "Accept the license first")
                setup.start()
                Response.empty
            }
            route == "GET /api/settings" -> Response.json(loadSettings().json())
            route == "PUT /api/settings" -> {
                val settings = Settings.parse(request.body.decodeToString())
                settingsFile.writeText(settings.json())
                Response.json(settings.json())
            }
            route.startsWith("POST /api/open/") -> open(request.path.removePrefix("/api/open/"))
            route == "GET /api/update" -> Response.json(updater.state())
            route == "POST /api/update/check" -> Response.json(updater.check())
            route == "POST /api/update/download" -> Response.json(updater.startDownload())
            route == "POST /api/update/cancel" -> Response.json(updater.cancel())
            route == "POST /api/update/install" -> Response.json(updater.install())
            route == "GET /api/terms" -> Response.json(
                JSONObject().put("accepted", accepted()).put("license", license).put("notice", notice).toString(),
            )
            route == "POST /api/terms" -> {
                termsFile.writeText(digest)
                Response.empty
            }
            route == "POST /api/quit" -> {
                events.quit()
                Response.empty
            }
            route == "POST /api/save" -> save(request)
            request.method == "GET" -> page(request.path)
            else -> Response.text(404, "Not found")
        }
    }

    private fun loadSettings() = Settings.parse(if (settingsFile.exists()) settingsFile.readText() else null)

    private fun job(request: Request, parse: (Map<String, Part>) -> Upload): Response {
        if (!accepted()) return Response.text(403, "Accept the license first")
        val upload = try {
            parse(multipart(request))
        } catch (error: BadRequest) {
            return Response.text(400, error.message ?: "Bad request")
        }
        return when (val outcome = jobs.run(upload, request::onClose)) {
            is Outcome.Done -> Response(
                200,
                outcome.wav,
                "audio/wav",
                mapOf(
                    "x-device" to Uri.encode(outcome.device ?: ""),
                    "x-marks" to outcome.marks.joinToString(",") { "%.3f".format(java.util.Locale.ROOT, it) },
                ),
            )
            Outcome.Busy -> Response.text(409, "Another job is running. Wait for it, or cancel it.")
            Outcome.Cancelled -> Response.text(499, "Cancelled")
            is Outcome.Failed -> Response.text(500, outcome.message)
        }
    }

    private fun wav(fields: Map<String, Part>, name: String): ByteArray {
        val data = fields[name]?.data ?: throw BadRequest("Missing $name")
        val sound = try {
            readWav(data).samples.size
        } catch (_: Exception) {
            0
        }
        if (sound == 0) throw BadRequest("$name is not a WAV file with sound in it")
        return data
    }

    private fun speak(fields: Map<String, Part>): Upload {
        val text = fields["text"]?.data?.decodeToString()?.trim()
        if (text.isNullOrEmpty()) throw BadRequest("Missing text")
        val raw = fields["settings"]?.data?.decodeToString() ?: "{}"
        try {
            JSONObject(raw)
        } catch (_: Exception) {
            throw BadRequest("The settings are not JSON")
        }
        val settings = Settings.parse(raw)
        val voice = if (settings.voice == "sample") wav(fields, "voice") else null
        return Upload.Speak(text, voice, settings)
    }

    /** The pages the help popup opens in the browser, and no others. */
    private fun open(link: String): Response {
        val repo = "https://github.com/MuhamadAjiW/Simple-Audio-Converter"
        val url = mapOf("issue" to "$repo/issues/new", "repo" to repo)[link]
            ?: return Response.text(404, "Unknown link")
        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        return Response.empty
    }

    /** Saves a result the page downloads into the phone's Downloads folder. */
    private fun save(request: Request): Response {
        val name = (request.query["name"] ?: "audio.wav").replace(Regex("[/\\\\]"), "_")
        val values = ContentValues().apply {
            put(MediaStore.Downloads.DISPLAY_NAME, name)
            // A batch's zip goes to Downloads as a zip, not as audio.
            put(MediaStore.Downloads.MIME_TYPE, if (name.endsWith(".zip", ignoreCase = true)) "application/zip" else "audio/wav")
            put(MediaStore.Downloads.IS_PENDING, 1)
        }
        val resolver = context.contentResolver
        val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
        if (uri == null) {
            events.notSaved(name)
            return Response.text(500, "The Downloads folder could not be written")
        }
        try {
            resolver.openOutputStream(uri)?.use { request.copyBody(it) } ?: throw IOException("The Downloads folder could not be written")
            resolver.update(uri, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
        } catch (error: Exception) {
            // A half-written file would look like a finished download.
            resolver.delete(uri, null, null)
            events.notSaved(name)
            return Response.text(500, error.message ?: "The file could not be saved")
        }
        events.saved(name)
        return Response.empty
    }

    private fun page(path: String): Response {
        val name = if (path == "/") "page.html" else path.removePrefix("/")
        if (name.contains("..")) return Response.text(404, "Not found")
        val bytes = try {
            asset("web/$name")
        } catch (_: FileNotFoundException) {
            return Response.text(404, "Not found")
        }
        return Response(200, bytes, types[name.substringAfterLast('.')] ?: "application/octet-stream")
    }

    private val types = mapOf(
        "html" to "text/html; charset=utf-8",
        "js" to "text/javascript; charset=utf-8",
        "css" to "text/css; charset=utf-8",
        "svg" to "image/svg+xml",
        "woff2" to "font/woff2",
        "png" to "image/png",
    )
}
