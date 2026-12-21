import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";

/** What the fake host sends for a path: a body, a status, or a connection that breaks after `cut` bytes once `until` resolves. */
export type Answer = {
  status?: number;
  body?: string | Uint8Array;
  type?: string;
  cut?: number;
  until?: () => Promise<void>;
  drop?: boolean;
};

/** One request the app made, as the fake host saw it. */
export type Seen = { path: string; range?: string };

/** A fake for every server the app reaches on the internet: GitHub and the model hosts. */
export type Host = {
  url: string;
  answer(path: string, answer: Answer): void;
  seen: Seen[];
  close(): Promise<void>;
};

function range(request: IncomingMessage, size: number): number | null {
  const start = /^bytes=(\d+)-$/.exec(request.headers.range ?? "")?.[1];
  return start === undefined || Number(start) >= size ? null : Number(start);
}

export async function startHost(): Promise<Host> {
  const answers = new Map<string, Answer>();
  const seen: Seen[] = [];
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? "/", "http://host").pathname;
    seen.push({ path, range: request.headers.range });
    const answer = answers.get(path) ?? { status: 404, body: "Not found" };
    if (answer.drop) return void request.socket.destroy();
    const whole = typeof answer.body === "string" ? new TextEncoder().encode(answer.body) : (answer.body ?? new Uint8Array());
    const from = answer.status ? null : range(request, whole.length);
    const body = whole.subarray(from ?? 0);
    response.writeHead(answer.status ?? (from === null ? 200 : 206), {
      "content-type": answer.type ?? "application/octet-stream",
      "content-length": body.length,
      ...(from === null ? {} : { "content-range": `bytes ${from}-${whole.length - 1}/${whole.length}` }),
    });
    if (answer.cut === undefined) return void response.end(body);
    // Closing before the app has stored the bytes can lose them, so the close waits for `until`.
    response.write(body.subarray(0, answer.cut), async () => {
      await answer.until?.();
      request.socket.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    answer: (path, answer) => void answers.set(path, answer),
    seen,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
