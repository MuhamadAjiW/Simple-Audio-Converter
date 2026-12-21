package io.github.muhamadajiw.simpleaudioconverter.core

import ai.onnxruntime.OnnxJavaType
import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import java.io.File
import java.nio.FloatBuffer
import java.nio.IntBuffer
import java.nio.LongBuffer

class Cancelled : Exception("Cancelled")

/** One conversion: it tells whoever runs it the device and the share done of how many pieces, and can be cancelled. */
abstract class Report {
    abstract fun device(name: String)
    abstract fun progress(share: Double, pieces: Int)

    @Volatile private var cancelled = false
    internal val run = OrtSession.RunOptions()

    /** Stops the model run in hand and every later one. */
    fun cancel() {
        cancelled = true
        run.setTerminate(true)
    }

    internal fun check() {
        if (cancelled) throw Cancelled()
    }
}

internal val env: OrtEnvironment by lazy { OrtEnvironment.getEnvironment() }

/** Opens a model on the processor, runs `use` with it, and frees it before returning. */
internal fun <T> withModel(path: File, report: Report, use: (OrtSession) -> T): T {
    report.check()
    return OrtSession.SessionOptions().use { options ->
        env.createSession(path.path, options).use { session ->
            report.device("CPU")
            use(session)
        }
    }
}

internal fun floats(data: FloatArray, vararg shape: Long): OnnxTensor = OnnxTensor.createTensor(env, FloatBuffer.wrap(data), shape)

internal fun ints(data: IntArray, vararg shape: Long): OnnxTensor = OnnxTensor.createTensor(env, IntBuffer.wrap(data), shape)

internal fun longs(data: LongArray, vararg shape: Long): OnnxTensor = OnnxTensor.createTensor(env, LongBuffer.wrap(data), shape)

/** A float output and its shape, copied out so the run's native memory can be freed. */
class Floats(val data: FloatArray, val shape: LongArray)

/** Runs the session on these inputs, frees them, and hands the named outputs to `read` before freeing those. */
internal fun <T> OrtSession.call(report: Report, inputs: Map<String, OnnxTensor>, read: (OrtSession.Result) -> T): T {
    report.check()
    try {
        return run(inputs, report.run).use(read)
    } catch (error: ai.onnxruntime.OrtException) {
        report.check()
        throw error
    } finally {
        inputs.values.forEach { it.close() }
    }
}

internal fun OrtSession.Result.floats(name: String): Floats {
    val tensor = get(name).orElseThrow { IllegalStateException("The model returned no $name") } as OnnxTensor
    val buffer = tensor.floatBuffer
    return Floats(FloatArray(buffer.remaining()).also { buffer.get(it) }, tensor.info.shape)
}

internal fun OrtSession.Result.ints(name: String): IntArray {
    val tensor = get(name).orElseThrow { IllegalStateException("The model returned no $name") } as OnnxTensor
    return when (tensor.info.type) {
        OnnxJavaType.INT64 -> tensor.longBuffer.let { buffer -> IntArray(buffer.remaining()) { buffer.get().toInt() } }
        else -> tensor.intBuffer.let { buffer -> IntArray(buffer.remaining()).also { buffer.get(it) } }
    }
}
