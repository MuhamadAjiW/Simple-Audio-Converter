import { readWav } from "./audio.ts";
import page from "./page.html";
import { compiled } from "./paths.ts";
import { type Outcome, run, type Upload } from "./runner.ts";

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
      return new Response(outcome.wav, { headers: { "content-type": "audio/wav" } });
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

function open(url: string) {
  const argv =
    process.platform === "win32"
      ? ["cmd", "/c", "start", "", url]
      : process.platform === "darwin"
        ? ["open", url]
        : ["xdg-open", url];
  try {
    Bun.spawn(argv, { stdio: ["ignore", "ignore", "ignore"] });
  } catch {}
}

const server = listen();
const url = `http://127.0.0.1:${server.port}/`;
console.log(`Win Voice is running at ${url}`);
console.log("Close this window to quit.");
open(url);
