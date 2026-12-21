import { readFile, writeFile } from "node:fs/promises";
import { readWav, writeWav } from "../../shared/audio.ts";
import { clean } from "./clean.ts";

try {
  const [source, out] = process.argv.slice(process.argv.indexOf("--clean") + 1);
  if (!source || !out) throw new Error("Usage: --clean <source.wav> <speech.wav>");
  const input = readWav(new Uint8Array(await readFile(source)));
  // The app reads these lines as progress; the last other line is the error.
  const speech = await clean(input, {
    device: (device) => console.error(`device ${device === "dml" ? "DirectML" : "CPU"}`),
    progress: (share, pieces) => console.error(`progress ${share.toFixed(4)} ${pieces}`),
  });
  await writeFile(out, writeWav({ rate: input.rate, samples: speech }));
  process.exit(0);
} catch (error) {
  console.error(String(error instanceof Error ? error.message : error).split("\n")[0]);
  process.exit(1);
}
