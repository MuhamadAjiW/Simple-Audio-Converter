import { dlopen, FFIType, ptr } from "bun:ffi";
import { join } from "node:path";
import { tempDir } from "./paths.ts";

// ONNX Runtime and the window's library link against these, and Windows does not ship them.
const libraries = ["vcruntime140.dll", "vcruntime140_1.dll", "msvcp140.dll", "msvcp140_1.dll", "msvcp140_atomic_wait.dll"];
const installer = "https://aka.ms/vs/17/release/vc_redist.x64.exe";

const user32 = () =>
  dlopen("user32.dll", {
    MessageBoxW: { args: [FFIType.ptr, FFIType.ptr, FFIType.ptr, FFIType.u32], returns: FFIType.i32 },
  });

const OK_CANCEL = 0x1;
const ERROR_ICON = 0x10;
const INFO_ICON = 0x40;
const OK = 1;

function ask(text: string, flags: number): number {
  const wide = (value: string) => ptr(Buffer.from(`${value}\0`, "utf16le"));
  const { symbols, close } = user32();
  try {
    return symbols.MessageBoxW(null, wide(text), wide("Simple Audio Converter"), flags);
  } finally {
    close();
  }
}

function missing(): string[] {
  // Bun's dlopen refuses a library opened without a symbol, so Windows loads each one itself.
  const { symbols, close } = dlopen("kernel32.dll", {
    LoadLibraryW: { args: [FFIType.ptr], returns: FFIType.ptr },
    FreeLibrary: { args: [FFIType.ptr], returns: FFIType.i32 },
  });
  try {
    return libraries.filter((name) => {
      const handle = symbols.LoadLibraryW(ptr(Buffer.from(`${name}\0`, "utf16le")));
      if (handle) symbols.FreeLibrary(handle);
      return !handle;
    });
  } finally {
    close();
  }
}

/** Installs the Microsoft Visual C++ Runtime from Microsoft when it is missing, or exits. */
export async function ensureRuntime() {
  if (missing().length === 0) return;
  const answer = ask(
    "Simple Audio Converter needs the Microsoft Visual C++ Runtime.\n\nDownload Microsoft's installer now? It shows Microsoft's license terms before it installs.",
    OK_CANCEL | INFO_ICON,
  );
  if (answer !== OK) process.exit(1);
  try {
    const response = await fetch(installer);
    if (!response.ok) throw new Error(`The download answered ${response.status}`);
    const path = join(tempDir, "vc_redist.x64.exe");
    await Bun.write(path, response);
    // The installer's own window shows Microsoft's license terms for the person to accept.
    const code = await Bun.spawn([path, "/install", "/norestart"]).exited;
    // 3010 asks for a restart, 1638 means a newer version is already installed, and 1602 is a refusal.
    if (code === 1602) process.exit(1);
    if (![0, 3010, 1638].includes(code)) throw new Error(`The installer stopped with code ${code}`);
  } catch (error) {
    ask(`The runtime could not be installed.\n\n${(error as Error).message}`, ERROR_ICON);
    process.exit(1);
  }
  const still = missing();
  if (still.length > 0) {
    ask(`These libraries are still missing: ${still.join(", ")}`, ERROR_ICON);
    process.exit(1);
  }
}
