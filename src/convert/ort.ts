import { join } from "node:path";
import { isMainThread } from "node:worker_threads";
import { type Backend, type InferenceSession, type OnnxValue, registerBackend, Tensor } from "onnxruntime-common";
import { ortDir } from "../paths.ts";

export { InferenceSession, Tensor } from "onnxruntime-common";

type NativeSession = {
  loadModel(path: string, options: InferenceSession.SessionOptions): unknown;
  inputMetadata: { name: string }[];
  outputMetadata: { name: string }[];
  run(feeds: unknown, fetches: unknown, options: unknown): Record<string, OnnxValue>;
  dispose(): void;
};
type Binding = {
  initOrtOnce(logLevel: number, tensor: typeof Tensor, mainThread: boolean): void;
  InferenceSession: new () => NativeSession;
  listSupportedBackends(): { name: string }[];
};

// onnxruntime-node requires its binding by a path relative to its own source, which a compiled executable lacks.
function loadBinding(): Binding {
  const module = { exports: {} as Binding };
  process.dlopen(module, join(ortDir, "onnxruntime_binding.node"));
  module.exports.initOrtOnce(3, Tensor, isMainThread);
  return module.exports;
}

function backendOf(binding: Binding): Backend {
  return {
    init: async () => {},
    createInferenceSessionHandler: async (model, options = {}) => {
      if (typeof model !== "string") throw new Error("Sessions load from a file");
      const session = new binding.InferenceSession();
      await session.loadModel(model, options);
      return {
        inputNames: session.inputMetadata.map((m) => m.name),
        outputNames: session.outputMetadata.map((m) => m.name),
        inputMetadata: [],
        outputMetadata: [],
        dispose: async () => session.dispose(),
        startProfiling: () => {},
        endProfiling: () => {},
        run: async (feeds, fetches, options) => session.run(feeds, fetches, options),
      };
    },
  };
}

let names: string[] | undefined;

/** Registers ONNX Runtime's native execution providers with onnxruntime-common once, and returns their names. */
export function backends(): string[] {
  if (names) return names;
  const binding = loadBinding();
  const backend = backendOf(binding);
  names = binding.listSupportedBackends().map(({ name }) => name);
  for (const name of names) registerBackend(name, backend, 100);
  return names;
}
