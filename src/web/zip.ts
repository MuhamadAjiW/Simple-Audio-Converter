import { t } from "./i18n/translate.ts";

/** A file inside a zip, by its name without folders. */
export type Packed = { name: string; blob: Blob };

/** A file that is not a zip, or a zip that cannot be read to its end. */
class BadZip extends Error {
  constructor(readonly damaged: boolean) {
    super(damaged ? "damaged" : "not a zip file");
  }
}

/** The notice for a zip that `unzip` could not read. */
export function zipProblem(name: string, error: unknown): string {
  if (!(error instanceof BadZip)) return t("{name} could not be read.", { name });
  return error.damaged ? t("{name} is damaged.", { name }) : t("{name} is not a zip file.", { name });
}

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
// Names are UTF-8.
const UTF8 = 0x0800;

const table = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = table[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export function isZip(file: Blob & { name?: string }): boolean {
  return /\.zip$/i.test(file.name ?? "") || file.type === "application/zip" || file.type === "application/x-zip-compressed";
}

/** Packs files into one zip, stored as they are, since WAV barely compresses. */
export async function zip(files: Packed[]): Promise<Blob> {
  const encoder = new TextEncoder();
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const body: BlobPart[] = [];
  const directory: BlobPart[] = [];
  let offset = 0;
  let size = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const crc = crc32(new Uint8Array(await file.blob.arrayBuffer()));
    const length = file.blob.size;
    if (offset + 30 + name.length + length > 0xffffffff) throw new Error(t("Too much for one zip. Download the files one at a time."));
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, LOCAL, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, UTF8, true);
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, length, true);
    local.setUint32(22, length, true);
    local.setUint16(26, name.length, true);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, CENTRAL, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint16(8, UTF8, true);
    entry.setUint16(12, time, true);
    entry.setUint16(14, date, true);
    entry.setUint32(16, crc, true);
    entry.setUint32(20, length, true);
    entry.setUint32(24, length, true);
    entry.setUint16(28, name.length, true);
    entry.setUint32(42, offset, true);
    body.push(local.buffer, name, file.blob);
    directory.push(entry.buffer, name);
    offset += 30 + name.length + length;
    size += 46 + name.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, END, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return new Blob([...body, ...directory, end.buffer], { type: "application/zip" });
}

/** The files in a zip, without folders, hidden files or macOS's resource forks. A file it cannot unpack comes back empty. */
export async function unzip(archive: Blob): Promise<Packed[]> {
  try {
    return await read(archive);
  } catch (error) {
    // A read past the end, as in a cut-off or zip64 archive, says so in words.
    throw error instanceof RangeError ? new BadZip(true) : error;
  }
}

async function read(archive: Blob): Promise<Packed[]> {
  const tail = new DataView(await archive.slice(Math.max(0, archive.size - 22 - 0xffff)).arrayBuffer());
  let end = -1;
  for (let at = tail.byteLength - 22; at >= 0 && end < 0; at--) if (tail.getUint32(at, true) === END) end = at;
  if (end < 0) throw new BadZip(false);
  const count = tail.getUint16(end + 10, true);
  const start = tail.getUint32(end + 16, true);
  const directory = new DataView(await archive.slice(start, start + tail.getUint32(end + 12, true)).arrayBuffer());
  const decoder = new TextDecoder();
  const files: Packed[] = [];
  for (let at = 0, index = 0; index < count; index++) {
    if (directory.getUint32(at, true) !== CENTRAL) throw new BadZip(true);
    const flags = directory.getUint16(at + 8, true);
    const method = directory.getUint16(at + 10, true);
    const packed = directory.getUint32(at + 20, true);
    const length = directory.getUint16(at + 28, true);
    const offset = directory.getUint32(at + 42, true);
    const path = decoder.decode(new Uint8Array(directory.buffer, at + 46, length));
    at += 46 + length + directory.getUint16(at + 30, true) + directory.getUint16(at + 32, true);
    const name = path.split("/").pop() ?? "";
    if (!name || name.startsWith(".") || path.startsWith("__MACOSX/")) continue;
    const head = new DataView(await archive.slice(offset, offset + 30).arrayBuffer());
    const from = offset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
    const data = archive.slice(from, from + packed);
    // An encrypted file, or one packed some other way, has no sound or text the page can read.
    const plain = !(flags & 1) && packed !== 0xffffffff;
    if (plain && method === 0) files.push({ name, blob: data });
    else if (plain && method === 8 && typeof DecompressionStream === "function") files.push({ name, blob: await inflate(data) });
    else files.push({ name, blob: new Blob() });
  }
  return files;
}

async function inflate(data: Blob): Promise<Blob> {
  try {
    return await new Response(data.stream().pipeThrough(new DecompressionStream("deflate-raw"))).blob();
  } catch {
    return new Blob();
  }
}
