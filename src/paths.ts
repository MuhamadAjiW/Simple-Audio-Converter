import { homedir } from "node:os";
import { dirname, join } from "node:path";

// A compiled executable runs its bundled modules from Bun's virtual file system.
export const compiled = /[\\/]\$bunfs[\\/]|~BUN/.test(import.meta.path);

/** The folder that holds the executable, or the repository in development. */
export const root = compiled ? dirname(process.execPath) : join(import.meta.dir, "..");

const host = `${process.platform === "win32" ? "windows" : process.platform}-${process.arch}`;

/** Where this person's choices live, which WIN_VOICE_DATA replaces for a test. */
export function dataDir(): string {
  if (process.env.WIN_VOICE_DATA) return process.env.WIN_VOICE_DATA;
  if (process.platform === "win32") return join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "Win Voice");
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", "Win Voice");
  return join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "win-voice");
}

/** Where the compiled app keeps what it unpacks and downloads: local to this PC, never roaming with the profile. */
function localDir(): string {
  if (process.env.WIN_VOICE_DATA) return process.env.WIN_VOICE_DATA;
  if (process.platform === "win32") return join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "Win Voice");
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", "Win Voice");
  return join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), "win-voice");
}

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

export const modelsDir = compiled ? join(localDir(), "models") : join(root, "models");

/** Where a downloaded update waits until it is installed. */
export const updateDir = join(localDir(), "update");
