import { readWav } from "./audio.ts";
import page from "./page.html";
import { compiled } from "./paths.ts";
import { type Outcome, progress, run, stop, type Upload } from "./runner.ts";
import { accept, accepted, terms } from "./terms.ts";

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
  return { kind: "speak", text: text.trim(), voice: await wav(form, "voice") };
}

async function convert(form: FormData): Promise<Upload> {
  return { kind: "convert", source: await wav(form, "source"), voice: await wav(form, "voice") };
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

function serve(port: number) {
  return Bun.serve({
    hostname: "127.0.0.1",
    port,
    idleTimeout: 0,
    development: !compiled,
    routes: {
      "/": page,
      "/api/speak": { POST: job(speak) },
      "/api/convert": { POST: job(convert) },
      "/api/progress": { GET: () => Response.json(progress()) },
      "/api/terms": {
        GET: async () => Response.json({ accepted: await accepted(), ...terms }),
        POST: async () => {
          await accept();
          return new Response(null, { status: 204 });
        },
      },
      "/api/quit": {
        POST: () => {
          parent.postMessage({ kind: "exit" });
          return new Response(null, { status: 204 });
        },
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
