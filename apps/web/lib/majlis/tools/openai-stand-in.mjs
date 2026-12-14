#!/usr/bin/env node
// A stand-in for OpenAI's Responses API, for the Majlis load test and local
// runs. It never calls OpenAI. It answers the two Majlis calls in the shape
// the strict JSON schemas ask for, after a set delay, so a local room
// behaves like one with live translation:
//
//   majlis_translations  "[en] <line>" for every language and line
//   majlis_question      "[ar] <question>"
//
//   STAND_IN_DELAY_MS=1000 node apps/web/lib/majlis/tools/openai-stand-in.mjs
//
// Point the web app at it with OPENAI_BASE_URL=http://127.0.0.1:8790/v1 and
// any OPENAI_MAJLIS_API_KEY. GET /stats counts the calls it answered.

import http from "node:http";

const port = Number(process.env.STAND_IN_PORT ?? 8790);
const delayMs = Number(process.env.STAND_IN_DELAY_MS ?? 1000);
const stats = { calls: 0, lines: 0, questions: 0 };

function answer(data, inputChars) {
  const text = JSON.stringify(data);
  return {
    status: "completed",
    output: [{ type: "message", content: [{ type: "output_text", text }] }],
    usage: { input_tokens: 400 + Math.ceil(inputChars / 2), output_tokens: Math.ceil(text.length / 3) },
  };
}

const server = http.createServer((request, response) => {
  if (request.method === "GET" && request.url === "/stats") {
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify(stats));
    return;
  }
  if (request.method !== "POST" || request.url !== "/v1/responses") {
    response.writeHead(404);
    response.end();
    return;
  }
  const chunks = [];
  request.on("data", (chunk) => chunks.push(chunk));
  request.on("end", () => {
    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      response.writeHead(400);
      response.end();
      return;
    }
    const input = JSON.parse(body.input);
    const format = body.text?.format?.name;
    let data;
    if (format === "majlis_translations") {
      stats.lines += input.lines.length;
      data = Object.fromEntries(
        input.languages.map(({ code }) => [code, input.lines.map((line) => `[${code}] ${line}`)]),
      );
    } else if (format === "majlis_question") {
      stats.questions += 1;
      data = { arabic: `[ar] ${input.question}` };
    } else {
      response.writeHead(400);
      response.end();
      return;
    }
    stats.calls += 1;
    setTimeout(() => {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify(answer(data, body.input.length)));
    }, delayMs);
  });
});

server.listen(port, "127.0.0.1", () => {
  console.log(`OpenAI stand-in on http://127.0.0.1:${port}/v1, delay ${delayMs} ms`);
});
