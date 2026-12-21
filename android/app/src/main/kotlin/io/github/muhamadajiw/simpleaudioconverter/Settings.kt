package io.github.muhamadajiw.simpleaudioconverter

import org.json.JSONObject

/** How Speak reads text, as the settings sheet edits it. The phone reads on its processor whatever `device` says. */
data class Settings(
    val voice: String = "sample",
    val description: String = "",
    val guidance: Double = 2.0,
    val steps: Int = 10,
    val seed: Long = 42,
    val pause: Double = 0.4,
    val device: String = "auto",
) {
    fun json(): String = JSONObject()
        .put("voice", voice)
        .put("description", description)
        .put("guidance", guidance)
        .put("steps", steps)
        .put("seed", seed)
        .put("pause", pause)
        .put("device", device)
        .toString()

    companion object {
        private const val MAX_SEED = 2147483647L

        /** Settings from untrusted JSON: each field that is missing or out of range takes its default. */
        fun parse(text: String?): Settings {
            val input = try {
                JSONObject(text ?: "{}")
            } catch (_: Exception) {
                JSONObject()
            }
            val defaults = Settings()
            fun number(key: String, min: Double, max: Double, default: Double): Double {
                val given = input.opt(key) as? Number ?: return default
                return given.toDouble().takeIf { it in min..max } ?: default
            }
            fun integer(key: String): Long? = (input.opt(key) as? Number)?.toDouble()?.takeIf { it % 1.0 == 0.0 }?.toLong()
            // A line break would split the text file the command reads, and a parenthesis would end the description early.
            val description = (input.opt("description") as? String)?.replace(Regex("[\\s()]+"), " ")?.trim()?.take(200) ?: ""
            val steps = integer("steps")?.takeIf { it in 4..30 }?.toInt() ?: defaults.steps
            val seed = integer("seed")?.takeIf { it in 0..MAX_SEED } ?: defaults.seed
            val device = input.opt("device") as? String
            return Settings(
                voice = if (input.opt("voice") == "description") "description" else "sample",
                description = description,
                guidance = number("guidance", 1.0, 4.0, defaults.guidance),
                steps = steps,
                seed = seed,
                pause = number("pause", 0.0, 2.0, defaults.pause),
                device = if (device == "gpu" || device == "cpu") device else "auto",
            )
        }
    }
}
