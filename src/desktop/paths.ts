import { existsSync, renameSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";

// A compiled executable runs its bundled modules from Bun's virtual file system.
export const compiled = /[\\/]\$bunfs[\\/]|~BUN/.test(import.meta.path);

/** The folder that holds the executable, or the repository in development. */
export const root = compiled ? dirname(process.execPath) : join(import.meta.dir, "..", "..");

const host = `${process.platform === "win32" ? "windows" : process.platform}-${process.arch}`;

const [name, old] =
  process.platform === "win32" || process.platform === "darwin"
    ? ["Simple Audio Converter", "Win Voice"]
    : ["simple-audio-converter", "win-voice"];

/** `parent/name`, moved there once from the folder of the app's old name, which stays in use while that move fails. */
function folder(parent: string): string {
  const path = join(parent, name);
  const before = join(parent, old);
  if (existsSync(path) || !existsSync(before)) return path;
  try {
    renameSync(before, path);
    return path;
  } catch {
    return before;
  }
}

const test = process.env.SIMPLE_AUDIO_CONVERTER_DATA;
const support = join(homedir(), "Library", "Application Support");
const settings =
  test ??
  folder(
    process.platform === "win32"
      ? (process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"))
      : process.platform === "darwin"
        ? support
        : (process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config")),
  );
const local =
  test ??
  folder(
    process.platform === "win32"
      ? (process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"))
      : process.platform === "darwin"
        ? support
        : (process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share")),
  );

/** Where this person's choices live, which SIMPLE_AUDIO_CONVERTER_DATA replaces for a test. */
export const dataDir = () => settings;

/** Where the compiled app keeps what it unpacks and downloads: local to this PC, never roaming with the profile. */
const localDir = () => local;

/** The files the executable carries for the runtime folder, by their place in it, such as `ort/onnxruntime.dll`. */
export const embedded = (Bun.embeddedFiles as (Blob & { name: string })[])
  // Bun names a file that has no extension with a trailing dot, as `voxcpm2-cli.`.
  .map((file) => ({ file, path: file.name.split("/").slice(-2).join("/").replace(/\.$/, "") }))
  .filter(({ path }) => /^(bin|ort)\//.test(path));

// Named by what it holds, so a newer executable unpacks beside an older one's files.
const runtimeKey = Bun.hash(embedded.map(({ path, file }) => `${path}:${file.size}`).join("\n")).toString(36);

/** Where the compiled app unpacks VoxCPM2's command and ONNX Runtime. */
export const runtimeDir = join(localDir(), "runtime", runtimeKey);

/** VoxCPM2's command and the libraries beside it. */
export const voxcpmDir = compiled ? join(runtimeDir, "bin") : join(root, "vendor", "voxcpm", host);

/** ONNX Runtime's Node binding and its libraries. */
export const ortDir = compiled
  ? join(runtimeDir, "ort")
  : join(root, "node_modules", "onnxruntime-node", "bin", "napi-v6", process.platform, process.arch);

// A test keeps its models in its own data folder, away from the repository's.
export const modelsDir = compiled || test ? join(localDir(), "models") : join(root, "models");

/** Where a downloaded update waits until it is installed. */
export const updateDir = join(localDir(), "update");

/** Where a job or a download keeps files it deletes afterwards. */
export const tempDir = tmpdir();

/** What an update replaces: the app bundle on macOS, otherwise the executable. */
export const appPath = /^(.*\.app)\/Contents\/MacOS\//.exec(process.execPath)?.[1] ?? process.execPath;
