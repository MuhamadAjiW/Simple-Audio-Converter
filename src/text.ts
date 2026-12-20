/** A decode step makes 0.16 s and a part stops at 200 steps, 32 s; 200 Indonesian characters took 69 steps, 11 s. */
const PART_CHARS = 200;

/** The text's paragraphs, each cut into the parts VoxCPM2 reads one at a time. */
export function paragraphsOf(text: string): string[][] {
  return text
    .split(/\r\n|[\n\r\u2028\u2029]/)
    .map((line) => split(line, PART_CHARS))
    .filter((parts) => parts.length > 0);
}

// Each keeps its separator in one capture group, so the pieces join back into the line.
const separators = [/([.!?…]+["'”’)\]]*\s+|[。！？]+\s*)/u, /([,;:]\s+|[，、；：]\s*)/u, /(\s+)/u];

/** Cuts a line at sentence ends, then commas, then spaces, then anywhere, packing pieces up to `limit` characters. */
function split(text: string, limit: number, level = 0): string[] {
  if (text.trim().length <= limit) return text.trim() ? [text.trim()] : [];
  const separator = separators[level];
  const pieces = separator ? cut(text, separator) : chunks(text, limit);
  const parts: string[] = [];
  let current = "";
  for (const piece of pieces) {
    if ((current + piece).trim().length <= limit) {
      current += piece;
      continue;
    }
    if (current.trim()) parts.push(current.trim());
    current = "";
    if (piece.trim().length <= limit) current = piece;
    else parts.push(...split(piece, limit, level + 1));
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function cut(text: string, separator: RegExp): string[] {
  const raw = text.split(separator);
  const pieces: string[] = [];
  for (let i = 0; i < raw.length; i += 2) pieces.push(raw[i]! + (raw[i + 1] ?? ""));
  return pieces;
}

function chunks(text: string, size: number): string[] {
  const chars = Array.from(text);
  const pieces: string[] = [];
  for (let i = 0; i < chars.length; i += size) pieces.push(chars.slice(i, i + size).join(""));
  return pieces;
}
