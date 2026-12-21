import { basename, join } from "node:path";
import { isMainThread } from "node:worker_threads";
import { type Backend, InferenceSession, type OnnxValue, registerBackend, Tensor } from "onnxruntime-common";
import { ortDir } from "../../desktop/paths.ts";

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

export type Device = "dml" | "cpu";

/** DirectML then the CPU on Windows, the CPU elsewhere. */
export function defaultDevices(): Device[] {
  return process.platform === "win32" ? ["dml", "cpu"] : ["cpu"];
}

const deviceOptions: Record<Device, InferenceSession.SessionOptions> = {
  // DirectML cannot run with memory patterns or parallel execution.
  dml: { executionProviders: ["dml"], enableMemPattern: false, executionMode: "sequential" },
  cpu: { executionProviders: ["cpu"] },
};

/** What a conversion tells whoever runs it: the device each model opens on, and the share done of how many pieces. */
export type Report = { device(device: Device): void; progress(share: number, pieces: number): void };

// A device that cannot open a session cannot open the next model's either.
const unusable = new Set<Device>();

/** Opens the model on the first device that can run it, falling back to the next when one fails. */
export async function withModel<T>(
  path: string,
  devices: Device[],
  report: Report,
  use: (session: InferenceSession) => Promise<T>,
): Promise<T> {
  const available = backends();
  const name = basename(path, ".onnx");
  let failure: unknown = new Error(`No execution provider for ${name}`);
  const candidates = devices.filter((d) => available.includes(d) && !unusable.has(d));
  // The worker's last stderr line is its error, so only a failure with a fallback is noted.
  const note = (device: Device, error: unknown) => {
    if (device !== candidates.at(-1)) console.error(`${name} leaves ${device}: ${String(error).split("\n")[0]}`);
  };
  for (const device of candidates) {
    let session: InferenceSession;
    try {
      session = await InferenceSession.create(path, deviceOptions[device]);
    } catch (error) {
      unusable.add(device);
      note(device, error);
      failure = error;
      continue;
    }
    report.device(device);
    try {
      return await use(session);
    } catch (error) {
      note(device, error);
      failure = error;
    } finally {
      await session.release();
    }
  }
  throw failure;
}
