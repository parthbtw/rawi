// REHEARSAL ONLY. Stand-ins that answer in the browser, so the steps of a
// capture can be tried without a speech wake, without a translation call and
// without a Majlis room. Nothing recorded with these is ever delivered: the
// lines they send say that they are a rehearsal.
const crypto = require("node:crypto");

const STUB = process.env.STUB || "http://127.0.0.1:8000";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Speech calls go to the stand-in server on this machine and the English of
// Listen is made up here.
async function speechRoutes(context) {
  await context.route(
    (url) => url.host.endsWith("modal.run"),
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const headers = {};
      for (const name of ["content-type", "origin", "accept"]) {
        const value = request.headers()[name];
        if (value) headers[name] = value;
      }
      const method = request.method();
      try {
        const response = await fetch(STUB + url.pathname, { method, headers, body: method === "GET" || method === "HEAD" ? undefined : request.postDataBuffer() });
        const body = Buffer.from(await response.arrayBuffer());
        const out = {};
        response.headers.forEach((value, name) => {
          if (!/^(content-length|transfer-encoding|connection)$/i.test(name)) out[name] = value;
        });
        out["access-control-allow-origin"] = request.headers().origin || "*";
        await route.fulfill({ status: response.status, headers: out, body });
      } catch (error) {
        await route.abort();
      }
    },
  );
  await context.route(
    (url) => url.pathname === "/api/translate",
    async (route) => {
      let sent = {};
      try {
        sent = JSON.parse(route.request().postData() || "{}");
      } catch {
        // Answer with no lines.
      }
      await sleep(700);
      const lines = (sent.lines || []).map((line) => ({ id: line.id, text_en: `Rehearsal English for line ${line.id}.` }));
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ model: "rehearsal", lines }) });
    },
  );
}

// A Majlis room that lives in this script, shared by every browser it is
// installed in. It answers the app's Majlis routes the way the server does
// when the live connection is not there: phones learn of lines by asking.
function fakeMajlis({ code = "135790", translateMs = 1200 } = {}) {
  const id = "00000000-0000-4000-8000-0000000000f7";
  const state = { room: null, lines: [], readers: new Map(), stageLangs: [], deleted: false, calls: [] };
  const words = {
    en: (n) => `Rehearsal line ${n}, in English.`,
    hi: (n) => `\u092A\u0942\u0930\u094D\u0935\u093E\u092D\u094D\u092F\u093E\u0938 \u0915\u0940 \u092A\u0902\u0915\u094D\u0924\u093F ${n}, \u0939\u093F\u0928\u094D\u0926\u0940 \u092E\u0947\u0902\u0964`,
    ur: (n) => `\u0645\u0634\u0642 \u06A9\u06CC \u0633\u0637\u0631 ${n}\u060C \u0627\u0631\u062F\u0648 \u0645\u06CC\u06BA\u06D4`,
  };
  const langs = () => [...new Set([...state.stageLangs, ...[...state.readers.values()].map((reader) => reader.lang)])].filter((lang) => words[lang]);
  const room = () => ({ ...state.room, line_count: state.lines.length, phones: state.readers.size, langs: langs() });
  const hostRoom = () => ({ ...room(), code_expires_at: state.room.expires_at, cap_micro_usd: 500_000, spent_micro_usd: 0, question_count: 0 });
  const gone = (route) => route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ error: { code: "room_not_found", message: "There is no such room." } }) });
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

  async function install(context) {
    await context.route(
      (url) => url.pathname.startsWith("/api/majlis/"),
      async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const method = request.method();
        const path = url.pathname.replace(/^\/api\/majlis/, "");
        let body = {};
        try {
          body = JSON.parse(request.postData() || "{}");
        } catch {
          // No body.
        }
        state.calls.push({ wall: Date.now(), method, path });
        if (path === "/rooms" && method === "POST") {
          const now = Date.now();
          state.room = { id, code, topic: `majlis-${id}`, title: body.title ?? null, status: "open", created_at: new Date(now).toISOString(), expires_at: new Date(now + 86_400_000).toISOString(), saved: false };
          state.stageLangs = body.stage_langs ?? [];
          state.deleted = false;
          return json(route, { room: room(), host_token: "rehearsal-" + crypto.randomBytes(8).toString("hex"), realtime: null }, 201);
        }
        if (path === "/join" && method === "POST") {
          if (!state.room || state.deleted || body.code !== code) return gone(route);
          const readerId = body.reader_id || `rehearsal-reader-${state.readers.size + 1}`;
          state.readers.set(readerId, { lang: body.lang });
          return json(route, { room: room(), reader_id: readerId, lines: state.lines, realtime: null });
        }
        if (!state.room || state.deleted || !path.startsWith(`/rooms/${id}`)) return gone(route);
        const rest = path.slice(`/rooms/${id}`.length);
        if (rest === "" && method === "GET") return json(route, { room: room(), questions: [], realtime: null });
        if (rest === "/lines" && method === "GET") {
          const after = Number(url.searchParams.get("after") ?? "-1");
          return json(route, { room: { status: state.room.status, line_count: state.lines.length, phones: state.readers.size }, lines: state.lines.filter((line) => line.seq > after) });
        }
        if (rest === "/lines" && method === "POST") {
          // The server translates before it stores and answers.
          await sleep(translateMs);
          const added = [];
          for (const line of body.lines || []) {
            if (state.lines.some((kept) => kept.seq === line.seq)) continue;
            const made = { seq: line.seq, ar: line.ar, tr: Object.fromEntries(langs().map((lang) => [lang, words[lang](line.seq + 1)])), terms: [], src: line.src ?? "mic", start: line.start ?? null, end: line.end ?? null };
            state.lines.push(made);
            added.push(made);
          }
          return json(route, { lines: added, delivered: false, translated: "all", reason: null, phones: state.readers.size, langs: langs(), gap_ms: 400 });
        }
        if (rest === "/readers" && method === "POST") {
          if (body.reader_id) state.readers.set(body.reader_id, { lang: body.lang });
          return json(route, { room: room() });
        }
        if (rest === "/backfill" && method === "POST") return json(route, { lines: [], busy: false, remaining: false, reason: null });
        if (rest === "/host" && method === "GET") return json(route, { room: hostRoom(), questions: [] });
        if (rest === "/host" && method === "POST") {
          const action = body.action;
          if (action === "delete") {
            state.deleted = true;
            return json(route, { room: null, deleted: true, delivered: false });
          }
          if (action === "end") state.room.status = "ended";
          if (action === "reopen") state.room.status = "open";
          if (action === "save") state.room = { ...state.room, saved: true, expires_at: null };
          if (action === "unsave") state.room = { ...state.room, saved: false, expires_at: new Date(Date.now() + 86_400_000).toISOString() };
          return json(route, { room: room(), deleted: false, delivered: false });
        }
        return json(route, { error: { code: "not_found", message: "Not part of the rehearsal." } }, 404);
      },
    );
  }
  return { state, install, roomId: id, code };
}

module.exports = { speechRoutes, fakeMajlis, STUB };
