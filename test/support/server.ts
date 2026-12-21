import type { FromServer } from "../../src/server/server.ts";

// The window is the only part of the app a flow leaves out; the server runs on a worker as it does in app.ts.
const server = new Worker(new URL("../../src/server/server.ts", import.meta.url).href);
server.onmessage = ({ data }: MessageEvent<FromServer>) => {
  if (data.kind === "ready") console.log(data.url);
  if (data.kind === "exit") process.exit(0);
};
