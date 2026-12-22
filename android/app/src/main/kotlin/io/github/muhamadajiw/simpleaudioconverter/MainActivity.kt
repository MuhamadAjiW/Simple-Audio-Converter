package io.github.muhamadajiw.simpleaudioconverter

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.JavascriptInterface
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
        view.addJavascriptInterface(Bars(), "systemBars")
        view.setOnApplyWindowInsetsListener { target, insets ->
            val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
            target.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsets.CONSUMED
        }
        view.webViewClient = object : WebViewClient() {
            override fun onPageFinished(page: WebView, url: String) {
                page.evaluateJavascript(SAVE_DOWNLOADS, null)
                page.evaluateJavascript(PAINT_BARS, null)
            }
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

    /** Paints the status and navigation bars the page's background, with icons that show on it. */
    private inner class Bars {
        @JavascriptInterface
        fun paint(css: String) {
            val rgb = Regex("\\d+").findAll(css).take(3).map { it.value.toInt() }.toList()
            if (rgb.size == 3) runOnUiThread { paint(Color.rgb(rgb[0], rgb[1], rgb[2])) }
        }

        // The older calls run only on the versions that still use them.
        @Suppress("DEPRECATION")
        private fun paint(color: Int) {
            val light = Color.luminance(color) > 0.5f
            // From Android 15 the bars are clear, and the WebView's own background shows through them.
            view.setBackgroundColor(color)
            if (Build.VERSION.SDK_INT < 35) {
                window.statusBarColor = color
                window.navigationBarColor = color
            }
            if (Build.VERSION.SDK_INT >= 30) {
                val icons = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
                window.insetsController?.setSystemBarsAppearance(if (light) icons else 0, icons)
            } else {
                val icons = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
                window.decorView.systemUiVisibility = if (light) icons else 0
            }
        }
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

            override fun notSaved(name: String) {
                current?.let { it.runOnUiThread { Toast.makeText(it, "Could not save $name", Toast.LENGTH_LONG).show() } }
            }
        }

        private fun server(activity: MainActivity): Server =
            running ?: Server(activity.applicationContext, events).also {
                it.start()
                running = it
            }

        /** Reports the page's background whenever its theme changes, and again once the colour has faded in. */
        private const val PAINT_BARS = """
            if (!window.paintsBars) {
              window.paintsBars = true;
              const paint = () => systemBars.paint(getComputedStyle(document.body).backgroundColor);
              new MutationObserver(paint).observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
              document.body.addEventListener("transitionend", (event) => {
                if (event.target === document.body && event.propertyName === "background-color") paint();
              });
              paint();
            }
        """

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
