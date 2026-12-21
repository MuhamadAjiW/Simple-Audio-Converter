package io.github.muhamadajiw.simpleaudioconverter.core

/** A decode step makes 0.16 s and a part stops at 200 steps, 32 s; 200 Indonesian characters took 69 steps, 11 s. */
private const val PART_CHARS = 200

/** The text's paragraphs, each cut into the parts VoxCPM2 reads one at a time. */
fun paragraphsOf(text: String): List<List<String>> =
    text.split(Regex("\r\n|[\n\r\u2028\u2029]")).map { split(it, PART_CHARS) }.filter { it.isNotEmpty() }

// JavaScript's \s, which Android's regular expressions have no flag for.
private const val SPACE = "[\\t\\n\\u000B\\f\\r \\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000\\uFEFF]"

// Each piece keeps its separator, so the pieces join back into the line.
private val separators = listOf(
    Regex("[.!?…]+[\"'”’)\\]]*$SPACE+|[。！？]+$SPACE*"),
    Regex("[,;:]$SPACE+|[，、；：]$SPACE*"),
    Regex("$SPACE+"),
)

/** Cuts a line at sentence ends, then commas, then spaces, then anywhere, packing pieces up to `limit` characters. */
private fun split(text: String, limit: Int, level: Int = 0): List<String> {
    if (text.trim().length <= limit) return if (text.isNotBlank()) listOf(text.trim()) else emptyList()
    val separator = separators.getOrNull(level)
    val pieces = if (separator != null) cut(text, separator) else chunks(text, limit)
    val parts = mutableListOf<String>()
    var current = ""
    for (piece in pieces) {
        if ((current + piece).trim().length <= limit) {
            current += piece
            continue
        }
        if (current.isNotBlank()) parts.add(current.trim())
        current = ""
        if (piece.trim().length <= limit) current = piece else parts.addAll(split(piece, limit, level + 1))
    }
    if (current.isNotBlank()) parts.add(current.trim())
    return parts
}

private fun cut(text: String, separator: Regex): List<String> {
    val pieces = mutableListOf<String>()
    var from = 0
    for (match in separator.findAll(text)) {
        pieces.add(text.substring(from, match.range.last + 1))
        from = match.range.last + 1
    }
    pieces.add(text.substring(from))
    return pieces
}

private fun chunks(text: String, size: Int): List<String> {
    val chars = text.codePoints().toArray()
    return (chars.indices step size).map { String(chars, it, minOf(size, chars.size - it)) }
}
