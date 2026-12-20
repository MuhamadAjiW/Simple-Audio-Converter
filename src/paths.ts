import { homedir } from "node:os";
import { dirname, join } from "node:path";

// A compiled executable runs its bundled modules from Bun's virtual file system.
export const compiled = /[\\/]\$bunfs[\\/]|~BUN/.test(import.meta.path);

/** The folder that holds the executable, or the repository in development. */
export const root = compiled ? dirname(process.execPath) : join(import.meta.dir, "..");

const host = `${process.platform === "win32" ? "windows" : process.platform}-${process.arch}`;

/** VoxCPM2's command and the libraries beside it. */
export const voxcpmDir = compiled ? join(root, "bin") : join(root, "vendor", "voxcpm", host);

/** ONNX Runtime's Node binding and its libraries. */
export const ortDir = compiled
  ? join(root, "ort")
  : join(root, "node_modules", "onnxruntime-node", "bin", "napi-v6", process.platform, process.arch);

export const modelsDir = join(root, "models");

/** Where this person's choices live, which WIN_VOICE_DATA replaces for a test. */
export function dataDir(): string {
  if (process.env.WIN_VOICE_DATA) return process.env.WIN_VOICE_DATA;
  if (process.platform === "win32") return join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "Win Voice");
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", "Win Voice");
  return join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "win-voice");
}
