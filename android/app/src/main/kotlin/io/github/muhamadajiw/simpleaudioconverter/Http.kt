package io.github.muhamadajiw.simpleaudioconverter

import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import kotlin.concurrent.thread

class Request(
    val method: String,
    val path: String,
    val query: Map<String, String>,
    val headers: Map<String, String>,
    private val length: Long,
    private val input: InputStream,
) {
    private var used = false

    /** The body, read into memory the first time a route asks for it. */
    val body: ByteArray by lazy {
        used = true
        if (length > Int.MAX_VALUE - 8) throw IOException("The upload is too large")
        val bytes = ByteArray(length.toInt())
        var read = 0
        while (read < bytes.size) {
            val count = input.read(bytes, read, bytes.size - read)
            if (count < 0) throw IOException("The upload stopped early")
            read += count
        }
        bytes
    }

    /** Copies the body to `output` a piece at a time, so a large upload never sits in memory whole. */
    fun copyBody(output: OutputStream) {
        used = true
        val buffer = ByteArray(1 shl 16)
        var left = length
        while (left > 0) {
            val count = input.read(buffer, 0, minOf(buffer.size.toLong(), left).toInt())
            if (count < 0) throw IOException("The upload stopped early")
            output.write(buffer, 0, count)
            left -= count
        }
    }

    /** Reads past a body no route asked for, so the reply is not cut off by an unread upload. */
    fun skipBody() {
        if (used) return
        used = true
        var left = length
        while (left > 0) {
            val count = input.skip(left)
            if (count <= 0) return
            left -= count
        }
    }

    /** Calls `action` once the page drops the connection, as it does when a job is cancelled. */
    fun onClose(action: () -> Unit) {
        // The watch reads past the body, so the body is read first.
        body
        thread(isDaemon = true) {
            try {
                if (input.read() == -1) action()
            } catch (_: IOException) {
                action()
            }
        }
    }
}

class Response(
    val status: Int,
    val body: ByteArray = ByteArray(0),
    val type: String? = null,
    val headers: Map<String, String> = emptyMap(),
) {
    companion object {
        fun text(status: Int, message: String) = Response(status, message.toByteArray(), "text/plain; charset=utf-8")
        fun json(value: String) = Response(200, value.toByteArray(), "application/json")
        val empty = Response(204)
    }
}

/** An HTTP/1.1 server on the loopback address, one request per connection, each on its own thread. */
class HttpServer(private val handle: (Request) -> Response) {
    private val socket: ServerSocket = listen()
    val port: Int get() = socket.localPort

    private fun listen(): ServerSocket {
        val loopback = InetAddress.getByName("127.0.0.1")
        return try {
            ServerSocket(47860, 50, loopback)
        } catch (_: IOException) {
            ServerSocket(0, 50, loopback)
        }
    }

    fun start() {
        thread(isDaemon = true, name = "http") {
            while (!socket.isClosed) {
                val client = try {
                    socket.accept()
                } catch (_: IOException) {
                    break
                }
                thread(isDaemon = true) { serve(client) }
            }
        }
    }

    private fun serve(client: Socket) {
        client.use {
            val input = BufferedInputStream(client.getInputStream())
            var request: Request? = null
            val response = try {
                request = read(input) ?: return
                handle(request)
            } catch (error: Exception) {
                Response.text(500, error.message ?: error.toString())
            }
            try {
                request?.skipBody()
            } catch (_: IOException) {
            }
            write(client, response)
        }
    }

    private fun read(input: InputStream): Request? {
        val head = readHead(input) ?: return null
        val lines = head.split("\r\n")
        val (method, target) = lines[0].split(" ").let { it[0] to it.getOrElse(1) { "/" } }
        val headers = lines.drop(1).filter { ':' in it }.associate {
            it.substringBefore(':').trim().lowercase() to it.substringAfter(':').trim()
        }
        val length = headers["content-length"]?.toLongOrNull() ?: 0
        val path = URLDecoder.decode(target.substringBefore('?'), "UTF-8")
        val query = target.substringAfter('?', "").split('&').filter { '=' in it }.associate {
            URLDecoder.decode(it.substringBefore('='), "UTF-8") to URLDecoder.decode(it.substringAfter('='), "UTF-8")
        }
        return Request(method, path, query, headers, length, input)
    }

    private fun readHead(input: InputStream): String? {
        val bytes = ByteArrayOutputStream()
        var matched = 0
        val end = byteArrayOf(13, 10, 13, 10)
        while (matched < 4) {
            val next = input.read()
            if (next < 0) return null
            bytes.write(next)
            matched = if (next.toByte() == end[matched]) matched + 1 else if (next == 13) 1 else 0
            if (bytes.size() > 65536) throw IOException("The request head is too large")
        }
        return bytes.toString("ISO-8859-1").removeSuffix("\r\n\r\n")
    }

    private fun write(client: Socket, response: Response) {
        val head = StringBuilder("HTTP/1.1 ${response.status} ${reason(response.status)}\r\n")
        response.type?.let { head.append("Content-Type: $it\r\n") }
        for ((name, value) in response.headers) head.append("$name: $value\r\n")
        head.append("Content-Length: ${response.body.size}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n")
        try {
            val output = client.getOutputStream()
            output.write(head.toString().toByteArray(Charsets.ISO_8859_1))
            output.write(response.body)
            output.flush()
        } catch (_: IOException) {
        }
    }

    private fun reason(status: Int) = when (status) {
        200 -> "OK"
        204 -> "No Content"
        400 -> "Bad Request"
        403 -> "Forbidden"
        404 -> "Not Found"
        409 -> "Conflict"
        499 -> "Client Closed Request"
        else -> "Error"
    }
}

class Part(val name: String, val filename: String?, val data: ByteArray)

/** The fields of a multipart/form-data body, by name. */
fun multipart(request: Request): Map<String, Part> {
    val type = request.headers["content-type"] ?: return emptyMap()
    val boundary = Regex("boundary=\"?([^\";]+)\"?").find(type)?.groupValues?.get(1) ?: return emptyMap()
    val body = request.body
    val delimiter = "--$boundary".toByteArray()
    val parts = mutableMapOf<String, Part>()
    var at = indexOf(body, delimiter, 0)
    while (at >= 0) {
        val start = at + delimiter.size
        if (start + 2 > body.size || (body[start] == '-'.code.toByte() && body[start + 1] == '-'.code.toByte())) break
        val headEnd = indexOf(body, "\r\n\r\n".toByteArray(), start)
        if (headEnd < 0) break
        val next = indexOf(body, "\r\n--$boundary".toByteArray(), headEnd + 4)
        if (next < 0) break
        val head = String(body, start, headEnd - start, Charsets.UTF_8)
        val name = Regex("name=\"([^\"]*)\"").find(head)?.groupValues?.get(1)
        val filename = Regex("filename=\"([^\"]*)\"").find(head)?.groupValues?.get(1)
        if (name != null) parts[name] = Part(name, filename, body.copyOfRange(headEnd + 4, next))
        at = next + 2
    }
    return parts
}

private fun indexOf(haystack: ByteArray, needle: ByteArray, from: Int): Int {
    outer@ for (i in from..haystack.size - needle.size) {
        for (j in needle.indices) if (haystack[i + j] != needle[j]) continue@outer
        return i
    }
    return -1
}
