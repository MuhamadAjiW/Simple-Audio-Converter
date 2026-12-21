import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { openExternal } from "../desktop/open.ts";
import { compiled, dataDir } from "../desktop/paths.ts";
import { type Outcome, progress, run, stop, type Upload } from "../jobs/runner.ts";
import { readWav } from "../shared/audio.ts";
import { parseSettings, type Settings } from "../shared/settings.ts";
import page from "../web/page.html";
import { setup, start } from "./setup.ts";
import { accept, accepted, terms } from "./terms.ts";
import { cancel, check, install, startDownload, update } from "./update.ts";

const port = 47860;

class BadRequest extends Error {}

function wav(form: FormData, name: string): Promise<Uint8Array> {
  const file = form.get(name);
  if (!(file instanceof Blob)) throw new BadRequest(`Missing ${name}`);
  return file.bytes().then((bytes) => {
    try {
      if (readWav(bytes).samples.length === 0) throw new Error("empty");
    } catch {
      throw new BadRequest(`${name} is not a WAV file with sound in it`);
    }
    return bytes;
  });
}

async function speak(form: FormData): Promise<Upload> {
  const text = form.get("text");
  if (typeof text !== "string" || !text.trim()) throw new BadRequest("Missing text");
  let settings: Settings;
  try {
    settings = parseSettings(JSON.parse(String(form.get("settings") ?? "{}")));
  } catch {
    throw new BadRequest("The settings are not JSON");
  }
  const voice = settings.voice === "sample" ? await wav(form, "voice") : null;
  return { kind: "speak", text: text.trim(), voice, settings };
}

const settingsFile = () => join(dataDir(), "settings.json");

async function loadSettings() {
  const file = Bun.file(settingsFile());
  return parseSettings((await file.exists()) ? await file.json().catch(() => null) : null);
}

/** The pages the help popup opens in the browser, and no others. */
const repo = "https://github.com/MuhamadAjiW/Simple-Audio-Converter";
const links: Record<string, string> = { issue: `${repo}/issues/new`, repo };

async function convert(form: FormData): Promise<Upload> {
  return { kind: "convert", source: await wav(form, "source"), voice: await wav(form, "voice") };
}

async function clean(form: FormData): Promise<Upload> {
  return { kind: "clean", source: await wav(form, "source") };
}

function respond(outcome: Outcome): Response {
  switch (outcome.kind) {
    case "done":
      return new Response(outcome.wav, {
        headers: {
          "content-type": "audio/wav",
          "x-device": encodeURIComponent(outcome.device ?? ""),
          "x-marks": outcome.marks.map((mark) => mark.toFixed(3)).join(","),
        },
      });
    case "busy":
      return new Response("Another job is running. Wait for it, or cancel it.", { status: 409 });
    case "cancelled":
      return new Response("Cancelled", { status: 499 });
    case "failed":
      return new Response(outcome.message, { status: 500 });
  }
}

function job(parse: (form: FormData) => Promise<Upload>) {
  return async (request: Request) => {
    if (!(await accepted())) return new Response("Accept the license first", { status: 403 });
    try {
      const upload = await parse(await request.formData());
      return respond(await run(upload, request.signal));
    } catch (error) {
      if (error instanceof BadRequest) return new Response(error.message, { status: 400 });
      throw error;
    }
  };
}

/** Whether a request came from this app's own page: sent to this address, and from no other site. */
function trusted(request: Request): boolean {
  const hosts = [`127.0.0.1:${server.port}`, `localhost:${server.port}`];
  const origin = request.headers.get("origin");
  return hosts.includes(request.headers.get("host") ?? "") && (origin === null || hosts.some((host) => origin === `http://${host}`));
}

// A page on another site, or a name pointed at this address, can't drive the app.
function own<R extends Request>(handler: (request: R) => Response | Promise<Response>) {
  return (request: R) => (trusted(request) ? handler(request) : new Response("Only the app's own page can use this", { status: 403 }));
}

function serve(port: number) {
  return Bun.serve({
    hostname: "127.0.0.1",
    port,
    idleTimeout: 0,
    development: !compiled,
    routes: {
      "/": page,
      "/api/speak": { POST: own(job(speak)) },
      "/api/convert": { POST: own(job(convert)) },
      "/api/clean": { POST: own(job(clean)) },
      "/api/progress": { GET: own(() => Response.json(progress())) },
      "/api/setup": {
        GET: own(async () => Response.json(await setup())),
        POST: own(async () => {
          if (!(await accepted())) return new Response("Accept the license first", { status: 403 });
          start();
          return new Response(null, { status: 204 });
        }),
      },
      "/api/settings": {
        GET: own(async () => Response.json(await loadSettings())),
        PUT: own(async (request) => {
          const settings = parseSettings(await request.json().catch(() => null));
          await mkdir(dataDir(), { recursive: true });
          await Bun.write(settingsFile(), JSON.stringify(settings, null, 2));
          return Response.json(settings);
        }),
      },
      "/api/open/:link": {
        POST: own((request) => {
          const url = links[request.params.link];
          if (!url) return new Response("Unknown link", { status: 404 });
          openExternal(url);
          return new Response(null, { status: 204 });
        }),
      },
      "/api/update": { GET: own(() => Response.json(update())) },
      "/api/update/check": { POST: own(async () => Response.json(await check())) },
      "/api/update/download": { POST: own(async () => Response.json(await startDownload())) },
      "/api/update/cancel": { POST: own(() => Response.json(cancel())) },
      // After a 204 the page quits this app, and the new one has already started.
      "/api/update/install": {
        POST: own(async () => ((await install()) ? new Response(null, { status: 204 }) : Response.json(update()))),
      },
      "/api/terms": {
        GET: own(async () => Response.json({ accepted: await accepted(), ...terms })),
        POST: own(async () => {
          await accept();
          return new Response(null, { status: 204 });
        }),
      },
      "/api/quit": {
        POST: own(() => {
          parent.postMessage({ kind: "exit" });
          return new Response(null, { status: 204 });
        }),
      },
    },
  });
}

function listen() {
  try {
    return serve(port);
  } catch (error) {
    if ((error as { code?: string }).code !== "EADDRINUSE") throw error;
    return serve(0);
  }
}

/** Messages between this server and the window, which runs on the main thread. */
export type FromServer = { kind: "ready"; url: string } | { kind: "stopped" } | { kind: "exit" };
export type ToServer = { kind: "quit" };

const parent = globalThis as unknown as {
  postMessage(message: FromServer): void;
  onmessage: ((event: MessageEvent<ToServer>) => void) | null;
};

const server = listen();
parent.onmessage = ({ data }) => {
  if (data.kind !== "quit") return;
  stop();
  parent.postMessage({ kind: "stopped" });
};
parent.postMessage({ kind: "ready", url: `http://127.0.0.1:${server.port}/` });
