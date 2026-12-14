#!/usr/bin/env node
// Serves the local stack of local-stack.sh at the same paths as a hosted
// Supabase project, for tests only:
//
//   /rest/v1/...              PostgREST (database functions)
//   /realtime/v1/api/...      Realtime's HTTP API (broadcast)
//   /realtime/v1/websocket    Realtime's WebSocket
//
// Like the hosted gateway, it turns the apikey header into the bearer token
// the services check. The local keys are JWTs signed with the stack's random
// secret: an anon one stands in for the publishable key and a service_role
// one for the secret key. It writes the web app's environment for this stack
// to $MAJLIS_LOCAL_DIR/app.env.
//
//   node apps/web/lib/majlis/tools/local-gateway.mjs

import { createHmac } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";

const stateDir = process.env.MAJLIS_LOCAL_DIR ?? "/tmp/rawi-majlis-local";
const settings = Object.fromEntries(
  readFileSync(`${stateDir}/env`, "utf8")
    .split("\n")
    .filter((line) => line.includes("="))
    .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
);
const port = Number(process.env.MAJLIS_LOCAL_GATEWAY_PORT ?? 54421);
const rest = new URL(settings.MAJLIS_LOCAL_REST);
const [realtimeHost, realtimePort] = settings.MAJLIS_LOCAL_REALTIME.split(":");
// Realtime picks its tenant from the first label of the Host header.
const REALTIME_TENANT_HOST = "realtime-dev.localhost";

function base64url(text) {
  return Buffer.from(text).toString("base64url");
}

function sign(role) {
  const now = Math.floor(Date.now() / 1000);
  const head = base64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = base64url(
    JSON.stringify({ role, iss: "rawi-majlis-local", iat: now, exp: now + 7 * 24 * 3600 }),
  );
  const signature = createHmac("sha256", settings.MAJLIS_LOCAL_JWT_SECRET)
    .update(`${head}.${body}`)
    .digest("base64url");
  return `${head}.${body}.${signature}`;
}

const anonKey = sign("anon");
const serviceKey = sign("service_role");
const base = `http://127.0.0.1:${port}`;
writeFileSync(
  `${stateDir}/app.env`,
  [
    `SUPABASE_URL=${base}`,
    `SUPABASE_SECRET_KEY=${serviceKey}`,
    `NEXT_PUBLIC_SUPABASE_URL=${base}`,
    `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${anonKey}`,
    "",
  ].join("\n"),
  { mode: 0o600 },
);

const HOP = new Set(["host", "connection", "keep-alive", "transfer-encoding", "upgrade"]);

function forward(request, response, target) {
  const headers = {};
  for (const [name, value] of Object.entries(request.headers)) {
    if (!HOP.has(name) && value !== undefined) headers[name] = value;
  }
  if (headers.authorization === undefined && typeof headers.apikey === "string") {
    headers.authorization = `Bearer ${headers.apikey}`;
  }
  headers.host = target.hostHeader;
  const upstream = http.request(
    {
      host: target.host,
      port: target.port,
      method: request.method,
      path: target.path,
      headers,
    },
    (answer) => {
      response.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(response);
    },
  );
  upstream.on("error", () => {
    if (!response.headersSent) response.writeHead(502);
    response.end();
  });
  request.pipe(upstream);
}

const server = http.createServer((request, response) => {
  const url = request.url ?? "/";
  if (url.startsWith("/rest/v1/")) {
    forward(request, response, {
      host: rest.hostname,
      port: rest.port,
      path: url.slice("/rest/v1".length),
      hostHeader: rest.host,
    });
    return;
  }
  if (url.startsWith("/realtime/v1/api/")) {
    forward(request, response, {
      host: realtimeHost,
      port: realtimePort,
      path: url.slice("/realtime/v1".length),
      hostHeader: REALTIME_TENANT_HOST,
    });
    return;
  }
  response.writeHead(404, { "Content-Type": "text/plain" });
  response.end("not served by the local gateway\n");
});

server.on("upgrade", (request, socket, head) => {
  const url = request.url ?? "/";
  if (!url.startsWith("/realtime/v1/websocket")) {
    socket.destroy();
    return;
  }
  const path = `/socket/websocket${url.slice("/realtime/v1/websocket".length)}`;
  const upstream = net.connect(Number(realtimePort), realtimeHost, () => {
    const lines = [`GET ${path} HTTP/1.1`, `Host: ${REALTIME_TENANT_HOST}`];
    for (let i = 0; i < request.rawHeaders.length; i += 2) {
      const name = request.rawHeaders[i];
      if (name.toLowerCase() === "host") continue;
      lines.push(`${name}: ${request.rawHeaders[i + 1]}`);
    }
    upstream.write(`${lines.join("\r\n")}\r\n\r\n`);
    if (head.length > 0) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  const close = () => {
    upstream.destroy();
    socket.destroy();
  };
  upstream.on("error", close);
  socket.on("error", close);
});

server.listen(port, "127.0.0.1", () => {
  console.log(`local gateway on ${base}; app environment in ${stateDir}/app.env`);
});
