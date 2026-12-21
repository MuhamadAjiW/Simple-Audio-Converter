package io.github.muhamadajiw.simpleaudioconverter

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.view.WindowInsets
import android.view.WindowManager
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast

class MainActivity : Activity() {
    private lateinit var view: WebView
    private var chooser: ValueCallback<Array<Uri>>? = null
    private var microphone: PermissionRequest? = null

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        current = this
        // A job or the first download runs for minutes, and a sleeping phone pauses it.
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        view = WebView(this)
        view.settings.javaScriptEnabled = true
        view.settings.domStorageEnabled = true
        view.settings.mediaPlaybackRequiresUserGesture = false
        view.setOnApplyWindowInsetsListener { target, insets ->
            val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
            target.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsets.CONSUMED
        }
        view.webViewClient = object : WebViewClient() {
            override fun onPageFinished(page: WebView, url: String) = page.evaluateJavascript(SAVE_DOWNLOADS, null)
        }
        view.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) = runOnUiThread {
                if (PermissionRequest.RESOURCE_AUDIO_CAPTURE !in request.resources) return@runOnUiThread request.deny()
                if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                } else {
                    microphone = request
                    requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), ASK_MICROPHONE)
                }
            }

            override fun onShowFileChooser(page: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                chooser?.onReceiveValue(null)
                chooser = callback
                val types = params.acceptTypes.filter { it.contains('/') }.ifEmpty { listOf("audio/*", "video/*") }
                val intent = Intent(Intent.ACTION_GET_CONTENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*")
                    .putExtra(Intent.EXTRA_MIME_TYPES, types.toTypedArray())
                startActivityForResult(intent, CHOOSE_FILE)
                return true
            }
        }
        setContentView(view)
        view.loadUrl(server(this).url)
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != CHOOSE_FILE) return super.onActivityResult(requestCode, resultCode, data)
        chooser?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data))
        chooser = null
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<String>, results: IntArray) {
        if (requestCode != ASK_MICROPHONE) return
        val request = microphone ?: return
        microphone = null
        if (results.firstOrNull() == PackageManager.PERMISSION_GRANTED) {
            request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
        } else request.deny()
    }

    override fun onDestroy() {
        if (isFinishing) running?.stop()
        if (current === this) current = null
        view.destroy()
        super.onDestroy()
    }

    companion object {
        private const val CHOOSE_FILE = 1
        private const val ASK_MICROPHONE = 2

        // One server for the process, which outlives any one window.
        private var running: Server? = null
        private var current: MainActivity? = null

        private val events = object : Server.Events {
            override fun quit() {
                current?.let { it.runOnUiThread { it.finishAndRemoveTask() } }
            }

            override fun saved(name: String) {
                current?.let { it.runOnUiThread { Toast.makeText(it, "Saved $name to Downloads", Toast.LENGTH_SHORT).show() } }
            }
        }

        private fun server(activity: MainActivity): Server =
            running ?: Server(activity.applicationContext, events).also {
                it.start()
                running = it
            }

        /** A WebView cannot save a blob: link, so the page's downloads go to the server, which saves them. */
        private const val SAVE_DOWNLOADS = """
            if (!window.savesDownloads) {
              window.savesDownloads = true;
              document.addEventListener("click", async (event) => {
                const link = event.target.closest && event.target.closest("a[download]");
                if (!link || !link.href.startsWith("blob:")) return;
                event.preventDefault();
                const blob = await (await fetch(link.href)).blob();
                await fetch("/api/save?name=" + encodeURIComponent(link.download || "audio.wav"), { method: "POST", body: blob });
              }, true);
            }
        """
    }
}
