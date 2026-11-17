// Private HTTP transport shared by the SQL and fixed-API candidates. No database imports.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { Socket } from "node:net";
import { LANGUAGE_RELEASE_PATH, type LanguageRuntimeConfig } from "./runtimeConfig.ts";
import { readBoundedBytes } from "./http.ts";

export type LanguageRuntimeEndpoint = { handle(request: Request): Promise<Response>; close(): Promise<void> };
export type LanguageHttpPolicy = { maxReleaseInFlight: number; maxResponseBytes: number; shutdownGraceMs: number };

const errorBody = (code: string) => JSON.stringify({ error: code });
class InvalidTransportRequest extends Error {}
function reply(response: ServerResponse, status: number, code: string) {
  if (response.destroyed || response.writableEnded) return;
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Connection": "close" });
  response.end(errorBody(code));
}
function requestHeaders(request: IncomingMessage, expectedHost: string) {
  const headers = new Headers(), seen = new Set<string>();
  for (let index = 0; index < request.rawHeaders.length; index += 2) {
    const name = request.rawHeaders[index].toLowerCase(), value = request.rawHeaders[index + 1];
    if (seen.has(name)) throw new InvalidTransportRequest("Duplicate header");
    seen.add(name);
    // Forwarding headers never choose the public origin, identity, or route.
    if (["cookie", "forwarded", "connection", "expect", "upgrade", "host", "transfer-encoding"].includes(name) ||
      name.startsWith("x-forwarded-")) continue;
    headers.set(name, value);
  }
  if (request.headers.host !== expectedHost) throw new InvalidTransportRequest("Invalid host");
  return headers;
}

function requestBody(incoming: IncomingMessage): ReadableStream<Uint8Array> {
  // Cancelling a Fetch reader must stop upload consumption, not destroy the socket
  // before the gateway can send its 413/408 response. The response owns cleanup.
  let detach = () => {};
  return new ReadableStream<Uint8Array>({
    start(controller) {
      let settled = false;
      incoming.pause();
      const data = (chunk: Buffer) => { incoming.pause(); if (!settled) controller.enqueue(chunk); };
      const end = () => { if (!settled) { settled = true; controller.close(); detach(); } };
      const failed = () => { if (!settled) { settled = true; controller.error(new Error("Upload interrupted")); detach(); } };
      detach = () => {
        settled = true; incoming.pause(); incoming.removeListener("data", data);
        incoming.removeListener("end", end); incoming.removeListener("aborted", failed);
      };
      incoming.on("data", data); incoming.once("end", end); incoming.once("aborted", failed);
      incoming.once("error", failed);
    },
    pull() { incoming.resume(); },
    cancel() { detach(); },
  }, { highWaterMark: 0 });
}

export async function startLanguageHttpRuntime(config: LanguageRuntimeConfig,
  handlers: { release: LanguageRuntimeEndpoint; delivery: LanguageRuntimeEndpoint },
  policy: LanguageHttpPolicy = { maxReleaseInFlight: 16, maxResponseBytes: Infinity, shutdownGraceMs: 20000 }) {
  const expectedHost = new URL(config.apiOrigin).host;
  let releases = 0;
  const sockets = new Set<Socket>(), controllers = new Set<AbortController>();
  let inFlight = 0, stopping = false, closing: Promise<void> | undefined;
  const server = createServer({ maxHeaderSize: 16384, headersTimeout: 10000, requestTimeout: 20000,
    keepAliveTimeout: 1000, connectionsCheckingInterval: 1000 }, (incoming, outgoing) => {
    if (stopping) { reply(outgoing, 503, "UNAVAILABLE"); return; }
    if (inFlight >= 16) { reply(outgoing, 429, "RATE_LIMITED"); return; }
    const controller = new AbortController(); controllers.add(controller); inFlight++;
    let releaseAdmitted = false;
    const abort = () => controller.abort();
    incoming.once("aborted", abort);
    outgoing.once("close", abort);
    outgoing.once("finish", () => { if (!incoming.complete) incoming.destroy(); });
    const timeout = setTimeout(() => { abort(); reply(outgoing, 504, "REQUEST_TIMEOUT"); }, 30000);
    const execute = async () => {
      const headers = requestHeaders(incoming, expectedHost), target = incoming.url ?? "";
      // Reject ambiguous encodings and normalization before constructing a Fetch URL.
      if (!/^\/[A-Za-z0-9/_?=.-]*$/.test(target) || target.includes("//") || target.includes("..")) {
        reply(outgoing, 400, "INVALID_REQUEST"); return;
      }
      const url = new URL(config.apiOrigin + target), method = incoming.method ?? "";
      if (url.pathname === "/healthz" && !url.search && method === "GET" && !headers.has("content-length") && !incoming.headers["transfer-encoding"]) {
        outgoing.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
        outgoing.end(JSON.stringify({ status: "ok", mode: config.releaseEnabled || config.deliveryEnabled ? "enabled" : "disabled" })); return;
      }
      const release = [`${LANGUAGE_RELEASE_PATH}/command`, `${LANGUAGE_RELEASE_PATH}/evidence`, `${LANGUAGE_RELEASE_PATH}/state`].includes(url.pathname);
      const delivery = url.pathname === `/language-releases/${config.build.scope}.json` || /^\/language-packs\/[a-f0-9]{64}\.json$/.test(url.pathname);
      if (!release && !delivery) { reply(outgoing, 404, "NOT_FOUND"); return; }
      if (!(release ? ["POST", "OPTIONS"] : ["GET"]).includes(method)) { reply(outgoing, 405, "METHOD_NOT_ALLOWED"); return; }
      if (method !== "POST" && (Number(incoming.headers["content-length"] ?? 0) > 0 || incoming.headers["transfer-encoding"])) {
        reply(outgoing, 400, "INVALID_REQUEST"); return;
      }
      // Route gates are enforced here as well as in the existing domain gateways.
      if (release && !config.releaseEnabled && method !== "OPTIONS") { reply(outgoing, 503, "RELEASE_DISABLED"); return; }
      if (delivery && !config.deliveryEnabled) { reply(outgoing, 404, "NOT_AVAILABLE"); return; }
      if (release && method === "POST") {
        if (releases >= policy.maxReleaseInFlight) { reply(outgoing, 429, "RATE_LIMITED"); return; }
        releases++; releaseAdmitted = true;
      }
      const options: RequestInit & { duplex?: "half" } = { method, headers, signal: controller.signal };
      if (method === "POST") { options.body = requestBody(incoming); options.duplex = "half"; }
      const response = await (release ? handlers.release : handlers.delivery).handle(new Request(url, options));
      const bytes = Number.isFinite(policy.maxResponseBytes) && response.body
        ? await readBoundedBytes(response.body, { maxBytes: policy.maxResponseBytes,
          length: response.headers.get("Content-Length"), signal: controller.signal })
        : new Uint8Array(await response.arrayBuffer());
      if (controller.signal.aborted || outgoing.destroyed) return;
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(bytes);
    };
    void execute().catch(error => reply(outgoing, error instanceof InvalidTransportRequest ? 400 : 503,
      error instanceof InvalidTransportRequest ? "INVALID_REQUEST" : "UNAVAILABLE")).finally(() => {
      clearTimeout(timeout); incoming.removeListener("aborted", abort); outgoing.removeListener("close", abort);
      if (releaseAdmitted) releases--;
      controllers.delete(controller); inFlight--;
    });
  });
  server.maxConnections = 64; server.maxRequestsPerSocket = 32;
  server.on("connection", socket => { sockets.add(socket); socket.once("close", () => sockets.delete(socket)); socket.setTimeout(30000, () => socket.destroy()); });
  server.on("clientError", (_error, socket) => {
    if (socket.writable) socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
    else socket.destroy();
  });
  server.on("checkContinue", (_request, response) => reply(response, 417, "EXPECTATION_FAILED"));
  server.on("checkExpectation", (_request, response) => reply(response, 417, "EXPECTATION_FAILED"));
  server.on("upgrade", (_request, socket) => socket.destroy());
  server.on("connect", (_request, socket) => socket.destroy());
  try {
    await new Promise<void>((resolve, reject) => {
      const failed = () => reject(new Error("Language runtime listener unavailable"));
      server.once("error", failed);
      server.listen(config.port, "127.0.0.1", () => { server.removeListener("error", failed); resolve(); });
    });
  } catch {
    await Promise.allSettled([handlers.release.close(), handlers.delivery.close()]);
    throw new Error("Language runtime listener unavailable");
  }
  return { address: `http://127.0.0.1:${config.port}`, close() {
    if (closing) return closing;
    stopping = true;
    closing = (async () => {
      const closed = new Promise<void>(resolve => server.close(() => resolve()));
      server.closeIdleConnections();
      const timer = setTimeout(() => { for (const controller of controllers) controller.abort(); for (const socket of sockets) socket.destroy(); }, policy.shutdownGraceMs);
      try { await closed; await Promise.all([handlers.release.close(), handlers.delivery.close()]); }
      finally { clearTimeout(timer); }
    })();
    return closing;
  } };
}

