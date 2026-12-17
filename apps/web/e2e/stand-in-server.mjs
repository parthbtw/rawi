// A local stand-in for the two outside services the clip page needs besides
// the speech service: the bucket that holds the sample audio, and OpenAI.
// It lets the browser tests run with no key, no cost and no audio in git.
//
//   GET  /samples/<any name>  a 20 second WAV tone
//   POST /v1/responses        an answer in the shape of OpenAI's Responses API
//   GET  /stats               how many translation calls were made
//   GET  /health

import { createServer } from "node:http";

const PORT = Number(process.env.STAND_IN_PORT ?? 8787);
const EXPECTED_KEY = process.env.STAND_IN_KEY ?? "e2e-test-key";
const SAMPLE_SECONDS = 20;
const SAMPLE_RATE = 16000;

function toneWav(seconds) {
  const count = seconds * SAMPLE_RATE;
  const buffer = Buffer.alloc(44 + count * 2);
  buffer.write("RIFF", 0, "ascii");
  buffer.writeUInt32LE(36 + count * 2, 4);
  buffer.write("WAVEfmt ", 8, "ascii");
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(SAMPLE_RATE * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36, "ascii");
  buffer.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i += 1) {
    const value = Math.round(2000 * Math.sin((2 * Math.PI * 220 * i) / SAMPLE_RATE));
    buffer.writeInt16LE(value, 44 + i * 2);
  }
  return buffer;
}

const sample = toneWav(SAMPLE_SECONDS);
const stats = { translationCalls: 0, translatedLines: 0, lastInput: null };

function send(response, status, body, headers = {}) {
  const payload = Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
  response.writeHead(status, {
    "Content-Type": Buffer.isBuffer(body) ? "audio/wav" : "application/json",
    "Content-Length": payload.length,
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "no-store",
    ...headers,
  });
  response.end(payload);
}

async function readJson(request) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", `http://${request.headers.host}`);
  try {
    if (request.method === "GET" && url.pathname === "/health") {
      return send(response, 200, { status: "ok" });
    }
    if (request.method === "GET" && url.pathname === "/stats") {
      return send(response, 200, stats);
    }
    if (request.method === "GET" && url.pathname.startsWith("/samples/")) {
      return send(response, 200, sample);
    }
    if (request.method === "POST" && url.pathname === "/v1/responses") {
      if (request.headers.authorization !== `Bearer ${EXPECTED_KEY}`) {
        return send(response, 401, { error: { message: "wrong key" } });
      }
      const body = await readJson(request);
      const input = JSON.parse(body.input);
      // With the line said before them, the route sends { before, lines }.
      const lines = typeof input.before === "string" ? input.lines : input;
      stats.translationCalls += 1;
      stats.translatedLines += lines.length;
      stats.lastInput = lines;
      const translations = lines.map(
        (line) => `Stand-in English for a line of ${line.split(" ").length} words`,
      );
      return send(response, 200, {
        status: "completed",
        model: body.model,
        output: [
          {
            type: "message",
            role: "assistant",
            content: [{ type: "output_text", text: JSON.stringify({ translations }) }],
          },
        ],
      });
    }
    return send(response, 404, { error: { message: "not found" } });
  } catch (error) {
    return send(response, 500, { error: { message: String(error) } });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`stand-in server on http://127.0.0.1:${PORT}`);
});
