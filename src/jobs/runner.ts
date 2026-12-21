import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Subprocess } from "bun";
import { root } from "../desktop/paths.ts";
import type { Progress } from "../shared/api.ts";
import type { Settings } from "../shared/settings.ts";
import { childTask } from "./child.ts";
import type { Launch, Task, Watch } from "./jobs.ts";
import { speakLaunch } from "./speak.ts";

/** A job as the page sends it, with each sound as the bytes of a WAV file. */
export type Upload =
  | { kind: "speak"; text: string; voice: Uint8Array | null; settings: Settings }
  | { kind: "convert"; source: Uint8Array; voice: Uint8Array }
  | { kind: "clean"; source: Uint8Array };

export type Outcome =
  | { kind: "done"; wav: Uint8Array<ArrayBuffer>; device: string | null; marks: number[] }
  | { kind: "busy" }
  | { kind: "cancelled" }
  | { kind: "failed"; message: string };

type State = { phase: "idle" } | { phase: "starting" } | { phase: "running"; child: Subprocess; watch: Watch };

let state: State = { phase: "idle" };

const tailLines = 12;

/** Runs one job at a time. A job asked for while another runs is refused. */
export async function run(upload: Upload, signal: AbortSignal): Promise<Outcome> {
  if (state.phase !== "idle") return { kind: "busy" };
  state = { phase: "starting" };
  let tmp: string | undefined;
  try {
    tmp = await mkdtemp(join(tmpdir(), "simple-audio-converter-"));
    const out = join(tmp, "out.wav");
    const { launch: first, watch } = await prepare(upload, tmp, out);
    let failure = "";
    for (let launch: Launch | undefined = first; launch; launch = launch.fallback) {
      if (signal.aborted) return { kind: "cancelled" };
      const { code, tail } = await spawn(launch, watch, signal);
      if (signal.aborted) return { kind: "cancelled" };
      if (code === 0) {
        const wav = await Bun.file(out).bytes();
        return { kind: "done", wav, device: watch.progress().device, marks: watch.marks() };
      }
      failure = tail || `Stopped with exit code ${code}`;
    }
    return { kind: "failed", message: failure };
  } catch (error) {
    return { kind: "failed", message: error instanceof Error ? error.message : String(error) };
  } finally {
    if (tmp) await rm(tmp, { recursive: true, force: true }).catch(() => {});
    state = { phase: "idle" };
  }
}

/** What the job in hand has done, or null when none runs. */
export function progress(): Progress | null {
  if (state.phase === "idle") return null;
  if (state.phase === "starting") return { device: null, steps: 0, done: 0, now: null };
  return state.watch.progress();
}

/** Kills the running job, so no child outlives the app. */
export function stop() {
  if (state.phase === "running") state.child.kill();
}

async function spawn(launch: Launch, watch: Watch, signal: AbortSignal): Promise<{ code: number; tail: string }> {
  const child = Bun.spawn(launch.argv, {
    cwd: root,
    env: { ...process.env, ...launch.env },
    stdin: "ignore",
    stdout: "ignore",
    stderr: "pipe",
    windowsHide: true,
  });
  state = { phase: "running", child, watch };
  const kill = () => child.kill();
  signal.addEventListener("abort", kill, { once: true });
  try {
    const [code, tail] = await Promise.all([child.exited, lastLines(child.stderr, watch)]);
    return { code, tail };
  } finally {
    signal.removeEventListener("abort", kill);
  }
}

async function prepare(upload: Upload, tmp: string, out: string): Promise<Task> {
  const voice = join(tmp, "voice.wav");
  if (upload.kind === "speak") {
    if (upload.voice) await Bun.write(voice, upload.voice);
    return speakLaunch({ text: upload.text, voice: upload.voice && voice, settings: upload.settings }, out, tmp);
  }
  const source = join(tmp, "source.wav");
  await Bun.write(source, upload.source);
  if (upload.kind === "clean") return childTask("--clean", [source, out]);
  await Bun.write(voice, upload.voice);
  return childTask("--convert", [source, voice, out]);
}

/** Echoes the child's stderr to ours, hands each line to the watch, and returns the last lines that were not progress. */
async function lastLines(stream: ReadableStream<Uint8Array>, watch: Watch): Promise<string> {
  const decoder = new TextDecoder();
  let lines: string[] = [];
  let partial = "";
  for await (const chunk of stream) {
    // A windowed app on Windows has no console to write to.
    try {
      process.stderr.write(chunk);
    } catch {}
    const parts = (partial + decoder.decode(chunk, { stream: true })).split(/[\r\n]+/);
    partial = parts.pop() ?? "";
    const kept = parts.filter((line) => line.trim() && !watch.read(line));
    lines = [...lines, ...kept].slice(-tailLines);
  }
  if (partial.trim() && !watch.read(partial)) lines = [...lines, partial].slice(-tailLines);
  return lines.join("\n");
}
