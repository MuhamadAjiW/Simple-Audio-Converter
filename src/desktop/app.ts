import type { FromServer } from "../server/server.ts";
import { openExternal } from "./open.ts";
import { compiled } from "./paths.ts";
import { ensureRuntime } from "./runtime.ts";
import { unpack } from "./unpack.ts";

if (process.platform === "win32") await ensureRuntime();
if (compiled) await unpack();

// The window's loop blocks this thread, so the server runs on its own.
// The executable's root is the repository, because the bundle also carries files from dist/.
const server = new Worker(compiled ? "./src/server/server.ts" : Bun.resolveSync("../server/server.ts", import.meta.dir));

function next(kind: FromServer["kind"]): Promise<FromServer> {
  return new Promise((resolve) => {
    const listen = ({ data }: MessageEvent<FromServer>) => {
      if (data.kind !== kind) return;
      server.removeEventListener("message", listen);
      resolve(data);
    };
    server.addEventListener("message", listen);
  });
}

/** Shows the page in a window and returns once it closes, or returns false when no window can open. */
async function showWindow(url: string): Promise<boolean> {
  try {
    const { Webview, SizeHint } = await import("webview-bun");
    const window = new Webview(false, undefined);
    if (!window.unsafeHandle) return false;
    window.title = "Simple Audio Converter";
    window.size = { width: 1040, height: 780, hint: SizeHint.NONE };
    // Declining the license closes the app; no job runs before it is accepted.
    window.bind("quitApp", () => process.exit(0));
    window.navigate(url);
    window.run();
    return true;
  } catch (error) {
    console.error(`No window: ${(error as Error).message}`);
    return false;
  }
}

const ready = await next("ready");
const url = ready.kind === "ready" ? ready.url : "";
console.log(`Simple Audio Converter is running at ${url}`);

if (process.argv.includes("--browser") || !(await showWindow(url))) {
  void next("exit").then(() => process.exit(0));
  if (!openExternal(url)) console.log(`Open ${url} in a browser.`);
  console.log("Close this window to quit.");
} else {
  const stopped = next("stopped");
  server.postMessage({ kind: "quit" });
  await Promise.race([stopped, Bun.sleep(3000)]);
  process.exit(0);
}
