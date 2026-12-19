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
