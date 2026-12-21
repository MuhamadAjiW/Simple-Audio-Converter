package io.github.muhamadajiw.simpleaudioconverter

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInstaller
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/** Checks GitHub for a newer release, downloads its APK and hands it to Android's installer, as the help popup asks. */
class Updater(private val context: Context) {
    private sealed interface State {
        data object Idle : State
        data object Checking : State
        data object Latest : State
        class Available(val version: String, val size: Long) : State
        class Downloading(val version: String, val size: Long, @Volatile var received: Long) : State
        class Ready(val version: String) : State
        class Failed(val message: String) : State
    }

    /** A newer release's APK, pinned by GitHub's hash of it. */
    private class Release(val version: String, val url: String, val size: Long, val sha256: String)

    /** A reason the app gives as it is, unlike a failed connection. */
    private class Refusal(message: String) : Exception(message)

    private val current: String = context.packageManager.getPackageInfo(context.packageName, 0).versionName ?: "0.0.0"
    private val dir = File(context.cacheDir, "update")
    @Volatile private var state: State = State.Idle
    @Volatile private var release: Release? = null
    /** Releases newer than this app, newest first, with their notes as written on GitHub. */
    @Volatile private var changes = JSONArray()
    @Volatile private var stopped = false

    private val action = "${context.packageName}.INSTALLED"
    private val receiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
                PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                    @Suppress("DEPRECATION")
                    val confirm = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return
                    context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                }
                // Declining Android's prompt leaves the update ready to install again.
                PackageInstaller.STATUS_SUCCESS, PackageInstaller.STATUS_FAILURE_ABORTED -> Unit
                else -> {
                    val reason = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "Android refused it"
                    state = State.Failed("The update could not be installed. $reason")
                }
            }
        }
    }

    init {
        val filter = IntentFilter(action)
        if (Build.VERSION.SDK_INT >= 33) context.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED)
        else context.registerReceiver(receiver, filter)
        // An APK no newer than this app was installed already, or never will be.
        dir.listFiles()?.forEach { file ->
            val made = Regex("^(\\d+\\.\\d+\\.\\d+)\\.apk").find(file.name)?.groupValues?.get(1)
            if (made == null || !newer(made, current)) file.delete()
        }
    }

    /** Where an update stands, as the page reads it. */
    fun state(): String {
        val json = JSONObject()
        when (val now = state) {
            State.Idle -> json.put("phase", "idle")
            State.Checking -> json.put("phase", "checking")
            State.Latest -> json.put("phase", "latest")
            is State.Available -> json.put("phase", "available").put("version", now.version).put("size", now.size)
            is State.Downloading -> json.put("phase", "downloading").put("version", now.version).put("size", now.size).put("received", now.received)
            is State.Ready -> json.put("phase", "ready").put("version", now.version)
            is State.Failed -> json.put("phase", "failed").put("message", now.message)
        }
        return JSONObject().put("current", current).put("install", "android").put("state", json).put("changes", changes).toString()
    }

    private fun fileOf(release: Release) = File(dir, "${release.version}.apk")

    /** Asks GitHub for its releases, and offers the newest when it is newer than this app. */
    fun check(): String {
        if (state is State.Downloading) return state()
        state = State.Checking
        state = try {
            val connection = (URL(RELEASES).openConnection() as HttpURLConnection).apply {
                connectTimeout = 15_000
                readTimeout = 15_000
                setRequestProperty("Accept", "application/vnd.github+json")
                setRequestProperty("User-Agent", "simple-audio-converter")
            }
            val all = try {
                if (connection.responseCode != 200) throw Refusal("GitHub answered ${connection.responseCode}. Try again later.")
                JSONArray(connection.inputStream.use { it.readBytes().decodeToString() })
            } finally {
                connection.disconnect()
            }
            val later = (0 until all.length()).map { all.getJSONObject(it) }
                .mapNotNull { each -> Regex("^v?(\\d+\\.\\d+\\.\\d+)$").find(each.getString("tag_name"))?.groupValues?.get(1)?.let { it to each } }
                .filter { (version, each) -> !each.optBoolean("prerelease") && newer(version, current) }
                .sortedWith { a, b -> if (newer(a.first, b.first)) -1 else 1 }
            val newest = later.firstOrNull()
            if (newest == null) {
                State.Latest
            } else {
                val (tag, body) = newest
                val assets = body.getJSONArray("assets")
                val asset = (0 until assets.length()).map { assets.getJSONObject(it) }.find { it.getString("name").endsWith("-android-arm64.apk") }
                val sha256 = Regex("^sha256:([0-9a-f]{64})$").find(asset?.optString("digest") ?: "")?.groupValues?.get(1)
                if (asset == null || sha256 == null) throw Refusal("Version $tag has no file for this phone yet.")
                val next = Release(tag, asset.getString("browser_download_url"), asset.getLong("size"), sha256)
                release = next
                changes = JSONArray(later.map { (version, each) ->
                    JSONObject().put("version", version).put("date", each.optString("published_at")).put("notes", if (each.isNull("body")) "" else each.getString("body"))
                })
                if (fileOf(next).exists()) State.Ready(tag) else State.Available(tag, next.size)
            }
        } catch (error: Refusal) {
            State.Failed(error.message ?: "")
        } catch (_: Exception) {
            State.Failed("Couldn't reach GitHub. Check the internet connection.")
        }
        return state()
    }

    /** Starts downloading the update on offer, carrying on from an earlier part. */
    @Synchronized
    fun startDownload(): String {
        val next = release
        if (state !is State.Available || next == null) return state()
        val running = State.Downloading(next.version, next.size, 0)
        state = running
        stopped = false
        thread(isDaemon = true, name = "update") {
            state = try {
                download(next.url, fileOf(next), next.sha256, next.size, "The update", { running.received = it }, { stopped })
                State.Ready(next.version)
            } catch (_: Stopped) {
                State.Available(next.version, next.size)
            } catch (error: Exception) {
                State.Failed(error.message ?: error.toString())
            }
        }
        return state()
    }

    fun cancel(): String {
        stopped = true
        return state()
    }

    /** Hands the downloaded APK to Android, which asks the person to confirm and then replaces this app. */
    fun install(): String {
        val next = release
        if (state !is State.Ready || next == null) return state()
        try {
            val installer = context.packageManager.packageInstaller
            val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
            params.setAppPackageName(context.packageName)
            val id = installer.createSession(params)
            installer.openSession(id).use { session ->
                val apk = fileOf(next)
                session.openWrite("app.apk", 0, apk.length()).use { output ->
                    apk.inputStream().use { it.copyTo(output) }
                    session.fsync(output)
                }
                val intent = Intent(action).setPackage(context.packageName)
                val pending = PendingIntent.getBroadcast(context, id, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE)
                session.commit(pending.intentSender)
            }
        } catch (error: IOException) {
            state = State.Failed("The update could not be installed. ${error.message}")
        }
        return state()
    }

    companion object {
        private const val RELEASES = "https://api.github.com/repos/MuhamadAjiW/Simple-Audio-Converter/releases?per_page=100"

        /** Whether version `a` comes after `b`, both as `1.2.3`. */
        fun newer(a: String, b: String): Boolean {
            val x = a.split(".").map { it.toIntOrNull() ?: 0 }
            val y = b.split(".").map { it.toIntOrNull() ?: 0 }
            for (i in 0 until 3) if (x.getOrElse(i) { 0 } != y.getOrElse(i) { 0 }) return x.getOrElse(i) { 0 } > y.getOrElse(i) { 0 }
            return false
        }
    }
}
