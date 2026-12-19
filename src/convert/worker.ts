import { readFile, writeFile } from "node:fs/promises";
import { readWav, writeWav } from "../audio.ts";
import { convert, RATE } from "./convert.ts";

try {
  const [source, voice, out] = process.argv.slice(process.argv.indexOf("--convert") + 1);
  if (!source || !voice || !out) throw new Error("Usage: --convert <source.wav> <voice.wav> <out.wav>");
  const read = async (path: string) => readWav(new Uint8Array(await readFile(path)));
  const samples = await convert(await read(source), await read(voice));
  await writeFile(out, writeWav({ rate: RATE, samples }));
  process.exit(0);
} catch (error) {
  console.error(String(error instanceof Error ? error.message : error).split("\n")[0]);
  process.exit(1);
}
