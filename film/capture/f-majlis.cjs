// Group F: one Majlis room, filmed on five windows at the same time.
//
//   node f-majlis.cjs <out dir> <live|rehearsal> <audio dir>
//
// The windows: the host's phone (it starts the room and speaks through the
// fake microphone), three reader phones that join by code and read in
// English, Hindi and Urdu, and the big screen at 1920 by 1080. All five are
// real Chromium windows on one virtual display, each read by its own ffmpeg
// and stamped by the one clock of this machine. The delivered files are cut
// to the same first frame and the same number of frames.
//
// "live" starts ONE real room on the live site with the real speech model
// (one speech wake), ends it and deletes it. "rehearsal" runs the same steps
// against a stand-in room and a stand-in speech server on this machine: no
// room, no wake, and nothing of it is ever delivered.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { BASE, PHONE, launch, newPhone, sleep, settle, writeJson } = require("./lib/phone.cjs");
const screen = require("./lib/screen.cjs");
const { fingers } = require("./lib/fingers.cjs");
const { watcher, majlisWatcher } = require("./lib/watch.cjs");
const { redact, redactText, screen_numbers, linkBar } = require("./lib/take.cjs");
const { speechRoutes, fakeMajlis } = require("./lib/rehearsal.cjs");

const [OUT, MODE, AUDIO] = process.argv.slice(2);
if (!OUT || !["live", "rehearsal"].includes(MODE) || !AUDIO) {
  console.error("usage: node f-majlis.cjs <out dir> <live|rehearsal> <audio dir>");
  process.exit(2);
}
const LIVE = MODE === "live";
// A rehearsal says so in every file name, unless it is written into a
// folder that says so itself (NAME_PREFIX="").
const prefix = LIVE ? "" : (process.env.NAME_PREFIX ?? "rehearsal-");
const motionDir = path.join(OUT, "motion");
const posterDir = path.join(OUT, "poster");
const work = path.join(motionDir, "_work", `${prefix}f-majlis`);
const SECRET_FILE = path.join(work, "room-secret.json");

const ROOM_NAME = "Rawi launch film";
const MIC_NAME = process.env.MAJLIS_MIC || "listen-mic-2";
// Seconds every window is held after the last line has reached the last one.
const HOLD_AFTER_LAST_S = Number(process.env.HOLD_AFTER_LAST_S ?? "13");
// Seconds of quiet between "all three readers are in" and the tap that
// opens the microphone.
const QUIET_BEFORE_VOICE_S = Number(process.env.QUIET_BEFORE_VOICE_S ?? "5");
// The fewest lines a good pass sends. With fewer, or with a line or a
// translation missing on any window, the microphone file is played once
// more in the same room.
const EXPECT_LINES = Number(process.env.EXPECT_LINES ?? "2");
const FORCE_SECOND = process.env.FORCE_SECOND === "1";
const SKIP_VCHECK = process.env.SKIP_VCHECK === "1";

// The host page is moved with a finger at its left edge: its list of sent
// lines scrolls inside itself and keeps a drag that starts on it.
const HOST_EDGE = { x: 8 };
const STAGE_VIEW = { width: 1920, height: 1080 };
const WINDOWS = [
  {
    key: "host",
    id: "f-majlis-host-en-2x",
    scale: 2,
    at: { x: 0, y: 0 },
    viewport: PHONE,
    mobile: true,
    mic: true,
    grabFps: Number(process.env.HOST_GRAB_FPS ?? "120"),
    shows: "The host's phone: the name of the gathering is typed, Start the Majlis is tapped, the host page opens with the room's code, the phones arrive, a finger taps Start listening, the start of two Mixat clips plays into the microphone, the lines the speech model wrote appear under Sent to the room with their English, then Stop listening, End the Majlis and the delete.",
  },
  {
    key: "reader-en",
    id: "f-majlis-reader-en-2x",
    scale: 2,
    at: { x: 1040, y: 0 },
    viewport: PHONE,
    mobile: true,
    reads: "en",
    grabFps: Number(process.env.READER_GRAB_FPS ?? "60"),
    shows: "A reader's phone that reads in English: the join page, the room's code typed on the app's keypad with real taps, the room opens, and each line arrives in Arabic with its English under it.",
  },
  {
    key: "reader-hi",
    id: "f-majlis-reader-hi-2x",
    scale: 2,
    at: { x: 2080, y: 0 },
    viewport: PHONE,
    mobile: true,
    reads: "hi",
    grabFps: Number(process.env.READER_GRAB_FPS ?? "60"),
    shows: "A reader's phone that reads in Hindi: the join page, a tap on Hindi, the room's code typed on the app's keypad with real taps, the room opens, and each line arrives in Arabic with its Hindi under it.",
  },
  {
    key: "reader-ur",
    id: "f-majlis-reader-ur-2x",
    scale: 2,
    at: { x: 3120, y: 0 },
    viewport: PHONE,
    mobile: true,
    reads: "ur",
    grabFps: Number(process.env.READER_GRAB_FPS ?? "60"),
    shows: "A reader's phone that reads in Urdu: the join page, a tap on Urdu, the room's code typed on the app's keypad with real taps, the room opens, and each line arrives in Arabic with its Urdu under it.",
  },
  {
    key: "stage",
    id: "f-majlis-stage-en-1080p",
    scale: 1,
    at: { x: 0, y: 1900 },
    viewport: STAGE_VIEW,
    mobile: false,
    grabFps: Number(process.env.STAGE_GRAB_FPS ?? "60"),
    shows: "The big screen of the room at 1920 by 1080: the note that the captions appear when the speaker starts, the QR code and the room's code, a light for each phone that joins, then each line in Arabic with its English under it, and at the end the note that the Majlis has ended.",
  },
];
const ONLY = (process.env.MAJLIS_WINDOWS || "").split(",").filter(Boolean);
const USED = ONLY.length ? WINDOWS.filter((spec) => ONLY.includes(spec.key)) : WINDOWS;

const sha256 = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
function micFile(name) {
  const wav = path.join(AUDIO, `${name}.wav`);
  const about = JSON.parse(fs.readFileSync(path.join(AUDIO, `${name}.json`), "utf8"));
  return { wav, about: { ...about, sha256: sha256(wav) } };
}

// Nothing that can open a door is ever written: no key, no token, no
// account name.
const scrub = (text) =>
  redactText(String(text))
    .replace(/[a-z0-9]{16,24}\.supabase\.co/gi, "[project].supabase.co")
    .replace(/apikey=[^&\s"']+/gi, "apikey=[key]")
    .replace(/sb_(publishable|secret)_[A-Za-z0-9_-]+/g, "[key]")
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g, "[token]")
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [token]")
    .replace(/("?(?:host_)?token"?\s*[:=]\s*"?)[A-Za-z0-9._~+/=-]{8,}/gi, "$1[token]");
const cleanUrl = (url) => scrub(redact(url));

const READY = () => {
  const status = document.querySelector('[data-testid="listen-status"]');
  return Boolean(status && status.dataset.activity === "ready");
};

// Live only: the speech model is woken before anything is recorded. A
// phone opens Listen once and waits until it says Ready.
async function wakeFirst() {
  const browser = await launch();
  const log = [];
  try {
    const { context, page } = await newPhone(browser, { speech: "live", mic: true });
    page.on("request", (r) => {
      if (/modal\.run/.test(r.url())) log.push({ wall: Date.now(), event: "request", method: r.method(), url: cleanUrl(r.url()) });
    });
    page.on("response", async (r) => {
      if (!/modal\.run/.test(r.url())) return;
      const entry = { wall: Date.now(), event: "response", status: r.status(), url: cleanUrl(r.url()) };
      log.push(entry);
      try {
        entry.body = scrub(await r.text()).slice(0, 600);
      } catch {
        // The status is enough.
      }
    });
    const started = Date.now();
    await page.goto(BASE + "/listen", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(READY, null, { timeout: 300_000, polling: 100 });
    const awake = Date.now();
    await context.close();
    return {
      what: "The wake before any recording: Listen was opened once and left until it said Ready.",
      opened_utc: new Date(started).toISOString(),
      ready_after_seconds: Math.round(awake - started) / 1000,
      speech_calls: log.map(({ wall, ...rest }) => ({ t: Math.round(wall - started) / 1000, ...rest })),
    };
  } finally {
    await browser.close().catch(() => {});
  }
}

// One window: its own browser, its own log, its own finger.
async function openWindow(spec, { mic, fake, room }) {
  const dir = path.join(work, spec.key);
  fs.mkdirSync(dir, { recursive: true });
  const id = prefix + spec.id;
  const w = { spec, id, dir, events: [], network: [], console: [], sockets: [], blocked: [], raw: path.join(dir, `${id}.raw.mkv`), mp4: path.join(motionDir, `${id}.mp4`), pages: [] };
  w.mark = (type, data = {}) => w.events.push({ wall: Date.now(), type, ...data });
  w.browser = await screen.launchHeaded({ scale: spec.scale, mic: spec.mic ? mic.wav : null, position: `${Math.round(spec.at.x / spec.scale)},${Math.round(spec.at.y / spec.scale)}` });
  Object.assign(w, await screen.openPhone(w.browser, { scale: spec.scale, speech: "live", mic: Boolean(spec.mic), at: spec.at, viewport: spec.viewport, mobile: spec.mobile }));
  const { context, page } = w;

  if (!LIVE) {
    await fake.install(context);
    if (spec.mic) await speechRoutes(context);
  }
  if (!spec.mic) {
    // Only the host's phone ever talks to the speech model.
    await context.route(
      (url) => url.host.endsWith("modal.run") || url.host.includes("openai"),
      async (route) => {
        w.blocked.push({ wall: Date.now(), url: cleanUrl(route.request().url()) });
        await route.abort();
      },
    );
  } else if (LIVE) {
    // One room, never a second: a second call to start one would be refused
    // here. It must never fire.
    await context.route(
      (url) => url.pathname === "/api/majlis/rooms",
      async (route) => {
        if (route.request().method() !== "POST") return route.continue();
        room.createCalls += 1;
        if (room.createCalls > 1) {
          w.blocked.push({ wall: Date.now(), url: cleanUrl(route.request().url()), why: "a second room" });
          return route.abort();
        }
        return route.continue();
      },
    );
  }
  await context.exposeBinding("__rawiCapture", (_source, json) => {
    try {
      w.events.push(JSON.parse(json));
    } catch {
      // Not ours.
    }
  });
  await context.addInitScript(watcher);
  await context.addInitScript(majlisWatcher);

  page.on("console", (m) => w.console.push({ wall: Date.now(), level: m.type(), text: scrub(m.text()).slice(0, 400) }));
  page.on("pageerror", (e) => w.console.push({ wall: Date.now(), level: "pageerror", text: scrub(e.message).slice(0, 400) }));
  page.on("framenavigated", (frame) => {
    if (frame !== page.mainFrame()) return;
    const to = new URL(frame.url()).pathname;
    w.pages.push(to);
    w.mark("nav", { to });
  });
  const interesting = (url) => /modal\.run|\/api\/|openai/.test(url);
  const open = new Map();
  w.waiting = (pattern) => [...open.values()].filter((entry) => pattern.test(entry.url)).length;
  page.on("request", (r) => {
    if (!interesting(r.url())) return;
    const entry = { wall: Date.now(), event: "request", method: r.method(), url: cleanUrl(r.url()), bytes: r.postDataBuffer()?.length ?? 0 };
    if (r.method() === "POST" && /\/api\/majlis\/rooms\/[^/]+\/lines$/.test(new URL(r.url()).pathname)) entry.sent = scrub(r.postData() || "").slice(0, 4000);
    w.network.push(entry);
    open.set(r, entry);
  });
  page.on("requestfailed", (r) => {
    if (!interesting(r.url())) return;
    open.delete(r);
    w.network.push({ wall: Date.now(), event: "failed", method: r.method(), url: cleanUrl(r.url()), error: scrub(r.failure()?.errorText ?? "") });
  });
  page.on("response", async (r) => {
    if (!interesting(r.url())) return;
    open.delete(r.request());
    const method = r.request().method();
    const where = new URL(r.url()).pathname;
    const entry = { wall: Date.now(), event: "response", method, url: cleanUrl(r.url()), status: r.status() };
    w.network.push(entry);
    try {
      if (method === "POST" && where === "/api/majlis/rooms") {
        // The answer holds the host's token. It stays in this script's
        // memory and in one scratch file that is removed when the room is
        // gone; it is never logged.
        const body = await r.json();
        if (body && body.room && body.host_token) {
          room.id = body.room.id;
          room.code = body.room.code;
          room.token = body.host_token;
          room.createdWall = entry.wall;
          room.realtimeOffered = Boolean(body.realtime);
          fs.writeFileSync(SECRET_FILE, JSON.stringify({ id: room.id, token: room.token, live: LIVE, created_utc: new Date(entry.wall).toISOString() }) + "\n", { mode: 0o600 });
          entry.answer = { room: { status: body.room.status, code: body.room.code, title: body.room.title }, realtime: body.realtime ? "offered" : "not offered" };
        }
      } else if (method === "POST" && where === "/api/majlis/join") {
        const body = await r.json();
        entry.answer = { phones: body?.room?.phones ?? null, langs: body?.room?.langs ?? null, lines_already_there: Array.isArray(body?.lines) ? body.lines.length : null, realtime: body?.realtime ? "offered" : "not offered" };
      } else if (/^\/api\/majlis\/rooms\/[^/]+\/lines$/.test(where)) {
        const body = await r.json();
        if (method === "POST") {
          entry.answer = {
            lines: (body.lines || []).map((line) => ({ seq: line.seq, ar: line.ar, tr: line.tr })),
            delivered: body.delivered ?? null,
            translated: body.translated ?? null,
            reason: body.reason ?? null,
            phones: body.phones ?? null,
            langs: body.langs ?? null,
            gap_ms: body.gap_ms ?? null,
          };
        } else {
          entry.answer = { lines: Array.isArray(body.lines) ? body.lines.length : null };
        }
      } else if (method === "POST" && /^\/api\/majlis\/rooms\/[^/]+\/host$/.test(where)) {
        const body = await r.json();
        entry.answer = { status: body?.room?.status ?? null, deleted: body?.deleted ?? null, delivered: body?.delivered ?? null };
      } else if (/\/health$|\/transcribe$/.test(where)) {
        entry.body = scrub(await r.text()).slice(0, 6000);
      }
    } catch {
      // Not readable; the status is enough.
    }
  });
  // The live connection of a reader or the big screen. Only what came in
  // is named; what the page sent holds a key and is never read.
  page.on("websocket", (socket) => {
    const address = cleanUrl(socket.url());
    w.sockets.push({ wall: Date.now(), event: "open", url: address });
    socket.on("framereceived", ({ payload }) => {
      if (typeof payload !== "string") return;
      try {
        const message = JSON.parse(payload);
        const parts = Array.isArray(message) ? { topic: message[2], event: message[3], payload: message[4] } : message;
        if (parts.event === "phx_reply" && parts.topic === "phoenix") return; // heartbeat
        w.sockets.push({ wall: Date.now(), event: "received", message: String(parts.event), inner: parts.payload && typeof parts.payload.event === "string" ? parts.payload.event : null, status: parts.payload && typeof parts.payload.status === "string" ? parts.payload.status : null, bytes: payload.length });
      } catch {
        // Not a message we can name.
      }
    });
    socket.on("close", () => w.sockets.push({ wall: Date.now(), event: "close", url: address }));
    socket.on("socketerror", (error) => w.sockets.push({ wall: Date.now(), event: "error", text: scrub(error).slice(0, 200) }));
  });
  if (spec.mic) {
    w.cdp.on("WebAudio.audioNodeCreated", (e) => w.mark("audio_node", { node: e.node.nodeType }));
    await w.cdp.send("WebAudio.enable");
  }
  w.finger = spec.mobile ? fingers({ page, cdp: w.cdp, mark: w.mark }) : null;
  return w;
}

// What a window has shown so far, read from its observer's events. The
// page is not asked anything.
function follow(w) {
  let cursor = 0;
  const seen = { lines: new Map(), header: null, notes: null, activity: null, listeningWalls: [], lastWall: null };
  return () => {
    for (; cursor < w.events.length; cursor += 1) {
      const event = w.events[cursor];
      if (event.type === "room_line") {
        const key = event.seq ?? `${event.arabic}#${[...seen.lines.keys()].filter((k) => typeof k === "string" && k.startsWith(event.arabic + "#")).length}`;
        seen.lines.set(key, { ...(seen.lines.get(key) || {}), seq: event.seq, arabic: event.arabic, lineWall: event.wall });
        seen.byText = seen.byText || new Map();
        seen.byText.set(event.arabic, key);
        seen.lastWall = event.wall;
      } else if (event.type === "room_translation") {
        const key = event.seq ?? (seen.byText && seen.byText.get(event.arabic));
        const line = seen.lines.get(key);
        if (line) {
          line.state = event.state;
          line.lang = event.lang;
          line.text = event.text;
          if (event.state === "ready" && !line.readyWall) line.readyWall = event.wall;
        }
        seen.lastWall = event.wall;
      } else if (event.type === "room_header") {
        seen.header = event.text;
      } else if (event.type === "room_notes") {
        seen.notes = event.text;
      } else if (event.type === "status" && event.attribute === "data-activity") {
        if (/^(listening|hearing|captioning)$/.test(event.value) && !/^(listening|hearing|captioning)$/.test(seen.activity || "")) seen.listeningWalls.push(event.wall);
        seen.activity = event.value;
      }
    }
    return seen;
  };
}

const until = async (test, ms, step = 40) => {
  const end = Date.now() + ms;
  for (;;) {
    const value = test();
    if (value) return value;
    if (Date.now() > end) return null;
    await sleep(step);
  }
};

async function majlisTake() {
  fs.mkdirSync(work, { recursive: true });
  fs.mkdirSync(posterDir, { recursive: true });
  const mic = micFile(MIC_NAME);
  const fake = LIVE ? null : fakeMajlis();
  const room = { id: null, code: null, token: null, createCalls: 0, ended: false, deleted: false };
  const record = { mode: MODE, started_utc: new Date().toISOString(), passes: [], choices: [] };
  const W = {};
  let aux = null;
  let failure = null;
  let recording = false;

  // Removes the room whatever happened, so that no room is ever left open.
  const hostCall = async (page, action) =>
    page.evaluate(
      async ({ id, token, action: wanted }) => {
        const response = await fetch(`/api/majlis/rooms/${id}/host`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ action: wanted }) });
        return response.status;
      },
      { id: room.id, token: room.token, action },
    );
  const roomStatus = async (page) =>
    page.evaluate(async (id) => {
      const response = await fetch(`/api/majlis/rooms/${id}`, { cache: "no-store" });
      let status = null;
      try {
        status = (await response.json())?.room?.status ?? null;
      } catch {
        // No body.
      }
      return { http: response.status, room_status: status };
    }, room.id);

  try {
    // ---- every window open and in place, nothing recorded yet ----
    for (const spec of USED) W[spec.key] = await openWindow(spec, { mic, fake, room });
    const host = W.host;
    const readers = USED.filter((spec) => spec.reads).map((spec) => W[spec.key]);
    const stage = W.stage || null;
    const all = Object.values(W);
    const looks = new Map(all.map((w) => [w, follow(w)]));
    const markAll = (type, data = {}) => all.forEach((w) => w.mark(type, data));

    // The helper browser, never recorded: it prints the poster and asks the
    // server whether the room is ended and gone.
    aux = { browser: await launch() };
    // Its first page only asks the server about the room (ended, gone).
    aux.statusContext = await aux.browser.newContext({ viewport: PHONE, locale: "en-US", timezoneId: "Asia/Dubai" });
    await aux.statusContext.route(
      (url) => url.host.endsWith("modal.run") || url.host.includes("openai"),
      (route) => route.abort(),
    );
    aux.statusPage = await aux.statusContext.newPage();
    await aux.statusPage.goto(BASE + "/stage", { waitUntil: "domcontentloaded" });

    await Promise.all([
      host.page.goto(BASE + "/majlis/new", { waitUntil: "networkidle" }),
      ...readers.map((reader) => reader.page.goto(BASE + "/majlis/join", { waitUntil: "networkidle" })),
      ...(stage ? [stage.page.goto(BASE + "/stage", { waitUntil: "networkidle" })] : []),
    ]);
    const startButton = host.page.getByRole("button", { name: "Start the Majlis" });
    await startButton.waitFor({ timeout: 30_000 });
    await host.page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => /Start the Majlis/.test(b.textContent) && !b.disabled), null, { timeout: 30_000 });
    for (const w of all) await settle(w.page, 600);
    for (const w of all) {
      // The join page's cursor blinks, so the two pictures can be taken on
      // either side of a blink: a few tries, the closest one counts.
      for (let i = 0; i < 6; i += 1) {
        const cal = await screen.calibrate(w.page, w.spec.scale, w.dir, { at: w.spec.at, viewport: w.spec.viewport });
        if (!w.cal || (cal.mse !== null && (w.cal.mse === null || cal.mse < w.cal.mse))) w.cal = cal;
        if (w.cal.mse !== null && w.cal.mse <= 1) break;
        await sleep(370);
      }
      if (w.cal.mse === null || w.cal.mse > 6) throw new Error(`${w.spec.key}: the display does not match the page (mse ${w.cal.mse})`);
    }

    if (LIVE) {
      record.wake = await wakeFirst();
      console.log(`wake: Listen says ready ${record.wake.ready_after_seconds} s after the page was opened`);
    }

    // ---- recording starts on all windows ----
    for (const w of all) w.recorder = screen.startRecording(w.raw, w.cal.region, { fps: w.spec.grabFps });
    recording = true;
    for (let i = 0; i < 60 && !all.every((w) => fs.existsSync(w.raw) && fs.statSync(w.raw).size > 1000); i += 1) await sleep(100);
    await sleep(1500);
    markAll("action_start");

    // The host names the gathering and starts the room.
    await host.finger.tap(host.page.getByLabel("Name of the gathering"), "Name of the gathering field");
    await sleep(500);
    await host.finger.type(ROOM_NAME, "the name of the gathering");
    await sleep(700);
    await host.finger.tap(startButton, "Start the Majlis");
    await host.page.waitForURL(/\/majlis\/host\/[^/]+$/, { timeout: 40_000 });
    if (!(await until(() => room.id && room.code, 10_000))) throw new Error("the room's answer was not seen");
    markAll("room_started", { code: room.code });
    console.log(`room started (${LIVE ? "LIVE" : "stand-in"}), code ${room.code}`);
    // The host page shows the code.
    const shownCode = `${room.code.slice(0, 3)} ${room.code.slice(3)}`;
    await host.page.getByText(shownCode, { exact: true }).first().waitFor({ timeout: 20_000 });
    host.mark("code_on_screen", { code: shownCode });
    await sleep(2500);

    // The big screen opens at the address of the host page's own link.
    if (stage) {
      const link = await host.page.getByRole("link", { name: "Open the big screen" }).getAttribute("href");
      stage.mark("opened_by_address", { address: link.replace(room.id, "[room id]"), what: "The address of the host page's Open the big screen link, typed into this second window: the big screen is another device." });
      await stage.page.goto(BASE + link, { waitUntil: "domcontentloaded" });
      await stage.page.getByText(shownCode, { exact: true }).first().waitFor({ timeout: 20_000 });
      stage.mark("code_on_screen", { code: shownCode });
      await sleep(1200);
      const full = stage.page.getByRole("button", { name: "Full screen" });
      if (await full.count()) {
        const box = await full.boundingBox();
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        stage.mark("mouse_click", { x: Math.round(x), y: Math.round(y), what: "Full screen" });
        await stage.page.mouse.click(x, y);
        await sleep(300);
        // The pointer leaves the picture area's content.
        await stage.page.mouse.move(960, 2);
        stage.mark("full_screen", { on: await stage.page.evaluate(() => document.fullscreenElement !== null) });
      } else {
        stage.mark("no_full_screen_button");
      }
      await sleep(1000);
    }

    // The three phones join, one after the other, each with real taps on
    // the app's own keypad.
    for (const reader of readers) {
      const reads = reader.spec.reads;
      if (reads !== "en") {
        await reader.finger.tap(reader.page.locator(`button[role="radio"][data-value="${reads}"]`), `Read in: ${reads}`);
        await sleep(650);
      }
      for (const digit of room.code) {
        await reader.finger.tap(reader.page.getByRole("button", { name: digit, exact: true }), `keypad ${digit}`);
        await sleep(300);
      }
      await reader.page.getByRole("button", { name: "Ask a question" }).waitFor({ timeout: 30_000 });
      reader.mark("joined");
      console.log(`${reader.spec.key}: in the room`);
      await sleep(700);
    }
    markAll("all_readers_in");
    const allIn = Date.now();
    const counted = await until(() => new RegExp(`\\b${readers.length} phones\\b`).test(looks.get(host)().header || ""), 8000);
    host.mark(counted ? "host_counts_all" : "host_count_not_seen", { header: looks.get(host)().header });

    // The host's finger moves the page only when the thing to tap is not
    // well on screen already.
    const inView = async (locator, wantedY, what) => {
      const box = await locator.first().boundingBox();
      if (box && box.y + box.height / 2 > 150 && box.y + box.height / 2 < 740) return;
      await host.finger.bring(locator, wantedY, what, HOST_EDGE);
    };
    // The host's finger brings the microphone card up.
    const startListening = host.page.getByRole("button", { name: "Start listening" });
    await host.finger.bring(startListening, Number(process.env.START_BUTTON_Y ?? "560"), "scroll to the microphone card", HOST_EDGE);

    for (let pass = 1; pass <= 2; pass += 1) {
      const quietUntil = (pass === 1 ? allIn : Date.now()) + QUIET_BEFORE_VOICE_S * 1000;
      // The speech model must say it is ready before the tap.
      const ready = await until(() => /ready/.test(looks.get(host)().activity || "") || (!LIVE && true), 90_000);
      if (!ready) host.mark("model_not_ready_before_tap", { activity: looks.get(host)().activity });
      if (quietUntil > Date.now()) await sleep(quietUntil - Date.now());
      const linesBefore = new Map(all.map((w) => [w, looks.get(w)().lines.size]));
      const listenedBefore = looks.get(host)().listeningWalls.length;
      await host.finger.tap(host.page.getByRole("button", { name: "Start listening" }), "Start listening");
      const tapped = Date.now();
      await until(() => looks.get(host)().listeningWalls.length > listenedBefore, 20_000, 10);
      const opened = looks.get(host)().listeningWalls[listenedBefore] ?? tapped;
      markAll("microphone_open", { pass, wall_of_listening: opened });
      await sleep(900);
      // The finger brings Sent to the room into view while the voice starts.
      if (pass === 1) await host.finger.bring(host.page.locator("#majlis-sent"), Number(process.env.SENT_TITLE_Y ?? "265"), "scroll to Sent to the room", HOST_EDGE);

      const speechEnd = mic.about.clips[mic.about.clips.length - 1].to_s;
      const audioOver = opened + (speechEnd + 1.5) * 1000;
      const giveUp = opened + (speechEnd + 45) * 1000;
      const fresh = (w) => {
        const seen = looks.get(w)();
        const lines = [...seen.lines.values()].slice(linesBefore.get(w));
        return { seen, lines };
      };
      let gaveUp = false;
      for (;;) {
        const now = Date.now();
        const hostNow = fresh(host);
        const busy = host.waiting(/transcribe|\/lines$/) > 0 || /hearing|captioning|starting|waking/.test(hostNow.seen.activity || "");
        const sent = hostNow.lines.length;
        const everywhere = sent > 0 && all.every((w) => {
          const { lines } = fresh(w);
          return lines.length >= sent && lines.every((line) => line.state === "ready" || line.state === "failed" || line.state === "none");
        });
        const lastWall = Math.max(...all.map((w) => looks.get(w)().lastWall ?? 0), opened);
        if (now > audioOver && !busy && everywhere && now - lastWall >= 2000) break;
        if (now > giveUp) {
          gaveUp = true;
          markAll("gave_up_waiting", { pass, activity: hostNow.seen.activity, sent });
          break;
        }
        await sleep(50);
      }
      const lastLanded = Math.max(...all.map((w) => looks.get(w)().lastWall ?? 0), opened);
      markAll("last_line_everywhere", { pass, wall: lastLanded });
      const holdUntil = lastLanded + HOLD_AFTER_LAST_S * 1000;
      // The microphone file must not run out while the room listens.
      const fileEnds = opened + (mic.about.seconds - 4) * 1000;
      if (Math.min(holdUntil, fileEnds) > Date.now()) await sleep(Math.min(holdUntil, fileEnds) - Date.now());
      markAll("hold_done", { pass, after_last_line_ms: Date.now() - lastLanded });

      // What every window holds at the end of the hold.
      const hostLines = fresh(host).lines;
      const table = all.map((w) => ({ window: w.spec.key, lines: fresh(w).lines.map((line) => ({ arabic: line.arabic, state: line.state ?? "none", text: line.text ?? null })) }));
      const doubts = [];
      if (gaveUp) doubts.push("the wait for the lines ran out");
      if (hostLines.length < EXPECT_LINES) doubts.push(`only ${hostLines.length} lines were sent`);
      for (const entry of table) {
        if (entry.lines.length < hostLines.length) doubts.push(`${entry.window} shows ${entry.lines.length} of ${hostLines.length} lines`);
        if (entry.lines.some((line) => line.state !== "ready")) doubts.push(`${entry.window} has a line without its translation`);
      }
      if (FORCE_SECOND && pass === 1) doubts.push("a second pass was asked for (rehearsal of the second pass)");

      // Stop listening.
      const stop = host.page.getByRole("button", { name: "Stop listening" });
      await inView(stop, 300, "scroll to Stop listening");
      await sleep(400);
      await host.finger.tap(stop, "Stop listening");
      await until(() => /^(off|ready)$/.test(looks.get(host)().activity || ""), 15_000);
      markAll("microphone_closed", { pass });
      record.passes.push({ pass, microphone_opened_utc: new Date(opened).toISOString(), lines_sent: hostLines.length, doubts, windows: table });
      console.log(`pass ${pass}: ${hostLines.length} lines sent; ${doubts.length ? "DOUBTS: " + doubts.join("; ") : "every window has every line and its translation"}`);
      await sleep(2000);
      if (doubts.length === 0 || pass === 2) break;
      // Once more in the same room: the same file through the microphone.
      markAll("second_pass", { why: doubts });
      await inView(host.page.getByRole("button", { name: "Start listening" }), 300, "scroll to the microphone card");
    }

    // The room's poster, from the host's own poster page, while the room is
    // still open. Printed by the helper browser with what the host's phone
    // keeps (the room and its key); the recorded windows are not touched.
    try {
      // What the host's phone keeps for this site, read without touching
      // its screen, and given to the helper browser.
      const kept = await host.page.evaluate(() => Object.entries(window.localStorage).map(([name, value]) => ({ name, value })));
      const state = { cookies: [], origins: [{ origin: new URL(BASE).origin, localStorage: kept }] };
      aux.context = await aux.browser.newContext({ storageState: state, viewport: PHONE, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: "en-US", timezoneId: "Asia/Dubai" });
      if (!LIVE) await fake.install(aux.context);
      await aux.context.route(
        (url) => url.host.endsWith("modal.run") || url.host.includes("openai"),
        (route) => route.abort(),
      );
      aux.page = await aux.context.newPage();
      await aux.page.goto(`${BASE}/majlis/host/${room.id}/poster`, { waitUntil: "networkidle" });
      await aux.page.getByRole("button", { name: "Print", exact: true }).waitFor({ timeout: 20_000 });
      await settle(aux.page, 800);
      const base = path.join(posterDir, `${prefix}f-majlis-poster`);
      await aux.page.screenshot({ path: `${base}-page-en-3x.png` });
      await aux.page.screenshot({ path: `${base}-page-whole-en-3x.png`, fullPage: true });
      await aux.page.pdf({ path: `${base}-a4.pdf`, preferCSSPageSize: true, printBackground: true });
      record.poster = {
        page: `${BASE}/majlis/host/[room id]/poster`,
        taken_utc: new Date().toISOString(),
        files: [`${prefix}f-majlis-poster-page-en-3x.png`, `${prefix}f-majlis-poster-page-whole-en-3x.png`, `${prefix}f-majlis-poster-a4.pdf`],
        how: "The host's own poster page (Print a poster on the host page), opened in a second browser that holds what the host's phone holds. The two pictures are the page on a phone, as it opens and whole. The PDF is what the page's Print button prints: one A4 sheet.",
        qr_holds: `${BASE}/majlis/join/${room.code}`,
      };
      markAll("poster_taken");
    } catch (error) {
      record.poster = { failed: scrub(error.message || error).slice(0, 300) };
      console.log("poster: FAILED " + record.poster.failed);
    }

    // The host ends the Majlis.
    const end = host.page.getByRole("button", { name: "End the Majlis" });
    await host.finger.bring(end, Number(process.env.END_BUTTON_Y ?? "520"), "scroll to the room's controls", HOST_EDGE);
    await sleep(1200);
    await host.finger.tap(end, "End the Majlis");
    const endTapped = Date.now();
    const endedOn = await Promise.all(readers.map((reader) => reader.page.getByText("The host ended this Majlis").first().waitFor({ timeout: 15_000 }).then(() => true, () => false)));
    const endedSeen = endedOn.every(Boolean);
    readers.forEach((reader, index) => reader.mark("ended_note_on_screen", { seen: endedOn[index] }));
    markAll("ended_on_every_phone", { seen: endedSeen });
    await sleep(4500);
    record.ended = { tapped_utc: new Date(endTapped).toISOString(), phones_said_ended: Boolean(endedSeen), server_after: LIVE ? await roomStatus(aux.statusPage) : { rehearsal_room_status: fake.state.room.status } };
    room.ended = true;
    console.log("ended: " + JSON.stringify(record.ended.server_after));

    // And deletes it, so nothing of it stays.
    const del = host.page.getByRole("button", { name: "Delete now" });
    await inView(del, 600, "scroll to Delete now");
    await sleep(700);
    await host.finger.tap(del, "Delete now");
    const yes = host.page.getByRole("button", { name: "Delete for everyone" });
    await yes.waitFor({ timeout: 10_000 });
    await sleep(1500);
    await host.finger.tap(yes, "Delete for everyone");
    const deleteTapped = Date.now();
    const deletedOn = await Promise.all(readers.map((reader) => reader.page.getByText("This Majlis was deleted").first().waitFor({ timeout: 12_000 }).then(() => true, () => false)));
    readers.forEach((reader, index) => reader.mark("deleted_note_on_screen", { seen: deletedOn[index] }));
    await sleep(3500);
    markAll("action_end");
    await sleep(800);
    for (const w of all) w.stopped = await w.recorder.stop();
    recording = false;
    record.deleted = { tapped_utc: new Date(deleteTapped).toISOString(), server_after: LIVE ? await roomStatus(aux.statusPage) : { rehearsal_room_deleted: fake.state.deleted } };
    room.deleted = LIVE ? record.deleted.server_after.http === 404 : fake.state.deleted;
    console.log("deleted: " + JSON.stringify(record.deleted.server_after));
    // The last screen of every window, for the record.
    for (const w of all) w.lastUrl = new URL(w.page.url());
  } catch (error) {
    failure = error;
    console.log("FAILED: " + scrub(error.stack || error.message || error));
  } finally {
    if (recording) for (const w of Object.values(W)) w.stopped = await w.recorder?.stop().catch(() => null);
    // No room is ever left behind.
    if (LIVE && room.id && room.token && !room.deleted) {
      for (const page of [aux?.statusPage, aux?.page, W.host?.page, W.stage?.page].filter(Boolean)) {
        try {
          const status = await hostCall(page, "delete");
          const after = await roomStatus(page);
          record.cleanup = { why: "the take broke before the room was deleted", delete_call_status: status, server_after: after };
          if (after.http === 404) {
            room.deleted = true;
            break;
          }
        } catch (error) {
          record.cleanup = { failed: scrub(error.message || error).slice(0, 200) };
        }
      }
      console.log("cleanup: " + JSON.stringify(record.cleanup));
    }
    for (const w of Object.values(W)) await w.browser?.close().catch(() => {});
    await aux?.browser?.close().catch(() => {});
    if (room.deleted || !LIVE) fs.rmSync(SECRET_FILE, { force: true });
    else if (room.id) console.log(`THE ROOM MAY STILL EXIST. Its id and key are in ${SECRET_FILE}`);
  }
  record.room = { name: ROOM_NAME, code: room.code, ended: room.ended, deleted: room.deleted, rooms_started: LIVE ? room.createCalls : 0, realtime_offered: room.realtimeOffered ?? null };
  return { W, record, failure, mic, room };
}

// The delivered files: every window cut to the same first frame and the
// same number of frames, and one file that holds the shared clock.
async function finish({ W, record, failure, mic, room }) {
  const all = Object.values(W).filter((w) => fs.existsSync(w.raw));
  if (!all.length) throw failure || new Error("nothing was recorded");
  const spans = all.map((w) => {
    const times = screen.frameTimes(w.raw);
    return { first: times[0], last: times[times.length - 1] };
  });
  const T0 = Math.max(...spans.map((span) => span.first));
  const T1 = Math.min(...spans.map((span) => span.last));
  const frames = Math.floor(((T1 - T0) / 1000) * 60);
  const t = (wall, zero) => Math.round(wall - zero) / 1000;
  const idText = (text) => (room.id ? String(text).split(room.id).join("[room id]") : String(text));
  const group = {
    id: `${prefix}f-majlis`,
    kind: "motion group",
    method: "real_time",
    how: "Five real Chromium windows on one virtual display, each read by its own ffmpeg while the pages ran at their true speed, all stamped by the one clock of the capture machine. Every file is cut to the same first frame (frame 0 is the same moment in all five, to within half a frame) and has the same number of frames. Not retimed.",
    mode: LIVE ? "live" : "REHEARSAL ONLY: a stand-in room and a stand-in speech server on the capture machine. Never part of the film.",
    recorded_utc: new Date(T0).toISOString(),
    fps: 60,
    frames,
    seconds: Math.round((frames / 60) * 1000) / 1000,
    room: record.room,
    wake: record.wake ?? null,
    passes: record.passes,
    poster: record.poster ?? null,
    ended: record.ended ?? null,
    deleted: record.deleted ?? null,
    cleanup: record.cleanup ?? null,
    take_failed: failure ? scrub(failure.message || failure).slice(0, 400) : null,
    windows: [],
  };

  for (const w of all) {
    const { spec } = w;
    const size = { w: spec.viewport.width * spec.scale, h: spec.viewport.height * spec.scale };
    const fin = await screen.finalize(w.raw, w.mp4, { crf: 12, size, fromWall: T0, slotCount: frames, grabFps: spec.grabFps });
    const measured = screen.length(w.mp4);
    if (measured.frames !== fin.slots) throw new Error(`${path.basename(w.mp4)} has ${measured.frames} frames, the recording fills ${fin.slots}`);
    const zero = fin.firstFrameWall;
    const repeats = SKIP_VCHECK ? null : screen.judder(w.mp4, w.dir);
    const bar = spec.mobile ? linkBar(w.mp4) : null;
    const timed = w.events.map(({ wall, ...rest }) => ({ t: t(wall, zero), ...rest })).sort((a, b) => a.t - b.t);
    // The first frame that shows a new picture after a change in the page,
    // where the picture stood still just before.
    const pictureAfter = (seconds) => {
      const slot = Math.round(seconds * 60);
      const slots = fin.newPictureSlots;
      let lo = 0;
      let hi = slots.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (slots[mid] < slot - 1) lo = mid + 1;
        else hi = mid;
      }
      if (lo >= slots.length) return null;
      const stillBefore = lo === 0 || slots[lo - 1] < slot - 6;
      return stillBefore ? Math.round((slots[lo] / 60) * 1000) / 1000 : null;
    };
    // Each line as this window showed it.
    const lines = [];
    const byKey = new Map();
    for (const event of timed) {
      if (event.type === "room_line") {
        const key = event.seq ?? `text:${event.arabic}:${lines.filter((line) => line.arabic === event.arabic).length}`;
        const line = { seq: event.seq, arabic: event.arabic, arabic_in_page_t: event.t, arabic_first_new_picture_t: pictureAfter(event.t), under_it: null };
        byKey.set(key, line);
        byKey.set(`last:${event.arabic}`, line);
        lines.push(line);
      } else if (event.type === "room_translation") {
        const line = byKey.get(event.seq ?? `last:${event.arabic}`);
        if (!line) continue;
        line.under_it = line.under_it || { language: event.lang, changes: [] };
        line.under_it.changes.push({ t: event.t, state: event.state, text: event.text });
        if (event.state === "ready" && line.under_it.ready_in_page_t === undefined) {
          line.under_it.ready_in_page_t = event.t;
          line.under_it.ready_first_new_picture_t = pictureAfter(event.t);
          line.under_it.text = event.text;
        }
      }
    }
    const pageUrl = w.lastUrl ? idText(w.lastUrl.origin + w.lastUrl.pathname) : null;
    const result = {
      id: w.id,
      file: path.basename(w.mp4),
      group: group.id,
      window: spec.key,
      kind: "motion",
      method: "real_time",
      how: `A real Chromium window on a virtual display, read by ffmpeg ${spec.grabFps} times a second while the page ran at its true speed, at the same time as the other windows of the group. Every picture sits at its true time on the 60 fps timeline (see placing). Not retimed. The file starts on the same moment and has the same number of frames as the other files of the group.`,
      pixels: `${size.w} x ${size.h}`,
      scale: spec.scale,
      phone: spec.mobile,
      page: pageUrl,
      pages_in_order: w.pages.map(idText),
      language: "en",
      reads_in: spec.reads ?? (spec.key === "stage" ? "en" : null),
      shows: spec.shows,
      recorded_utc: new Date(zero).toISOString(),
      speech_service: spec.mic ? (LIVE ? "live" : "REHEARSAL ONLY: a stand-in server on the capture machine answered. Never part of the film.") : "never reached from this window (blocked)",
      fps: 60,
      frames: measured.frames,
      seconds: measured.seconds,
      ...screen_numbers(fin),
      placing: fin.placing,
      repeated_frames_in_motion: repeats,
      display_matches_page_mse: w.cal ? w.cal.mse : null,
      browser_link_bar: bar,
      encoder_errors: w.stopped && w.stopped.errors ? w.stopped.errors.slice(0, 300) : "",
      take_failed: group.take_failed,
      times: "Seconds from this file's first frame. Line and translation times are the moment the page's document changed; the picture shows the change a few frames later (the page draws it and fades it in). Where the screen stood still before the change, first_new_picture_t is the first frame that shows a new picture after it.",
      lines,
      events: timed.filter((e) => e.t >= -0.05).map((e) => (e.type === "nav" ? { ...e, to: idText(e.to) } : e)),
      events_before_first_frame: timed.filter((e) => e.t < -0.05).map((e) => (e.type === "nav" ? { ...e, to: idText(e.to) } : e)),
      network: w.network.map(({ wall, ...rest }) => ({ t: t(wall, zero), ...rest, url: idText(rest.url) })),
      live_connection: w.sockets.map(({ wall, ...rest }) => ({ t: t(wall, zero), ...rest })),
      console: w.console.map(({ wall, ...rest }) => ({ t: t(wall, zero), ...rest, text: idText(rest.text) })),
      blocked: w.blocked.map(({ wall, ...rest }) => ({ t: t(wall, zero), ...rest })),
      first_frame_wall_ms: zero,
    };
    if (spec.mic) {
      const listening = timed.filter((e) => e.type === "status" && e.attribute === "data-activity" && e.value === "listening");
      const node = timed.find((e) => e.type === "audio_node" && /MediaStream/.test(e.node));
      const opens = timed.filter((e) => e.type === "microphone_open");
      result.microphone = {
        fed_file: path.basename(mic.wav),
        fed_file_sha256: mic.about.sha256,
        fed_file_layout: mic.about,
        page_says_listening_t: listening.map((e) => e.t),
        browser_microphone_node_t: node ? node.t : null,
        file_starts_t: opens.map((e) => t(e.wall_of_listening, zero)),
        file_starts_t_uncertainty_ms: 20,
        file_starts_how: "The file starts to play when the browser opens the microphone, which is the moment the page first says Listening (measured for Listen with test tones on the same machine: within 20 ms). Speech of a clip is heard at file_starts_t plus the clip's from_s.",
        microphone_permission: "Granted before the take, as on a phone that has used Rawi before.",
      };
      result.typing = "Text is typed one key at a time into the focused field. This browser has no on-screen keyboard, so none is shown.";
    }
    if (spec.key === "stage") {
      result.full_screen = "A mouse click on the page's own Full screen button. The page then is in full screen (it hides the button), and the recording is the page area of 1920 by 1080. The virtual display has no window manager, so the browser's bars stayed above the page; they are outside the recorded area.";
    }
    writeJson(path.join(motionDir, `${w.id}.json`), result);
    if (process.env.KEEP_RAW !== "1") fs.rmSync(w.raw, { force: true });
    group.windows.push({
      window: spec.key,
      id: w.id,
      file: result.file,
      pixels: result.pixels,
      grabbed_per_second: spec.grabFps,
      new_pictures_per_second_while_moving: result.measured_new_frames_per_second,
      first_frame_utc: result.recorded_utc,
      lines: lines.map((line) => ({ seq: line.seq, arabic: line.arabic, arabic_t: line.arabic_in_page_t, language: line.under_it?.language ?? null, text: line.under_it?.text ?? null, ready_t: line.under_it?.ready_in_page_t ?? null })),
      marks: timed.filter((e) => ["room_started", "all_readers_in", "microphone_open", "last_line_everywhere", "hold_done", "microphone_closed", "poster_taken", "ended_on_every_phone", "joined", "second_pass"].includes(e.type)).map((e) => ({ t: e.t, mark: e.type, pass: e.pass })),
      microphone: result.microphone ? { fed_file: result.microphone.fed_file, file_starts_t: result.microphone.file_starts_t } : undefined,
    });
    console.log(`${spec.key}: ${result.file} ${result.frames} frames ${result.seconds} s, new pictures a second while moving ${result.measured_new_frames_per_second}, grabbed ${fin.grabbed} in ${fin.grabSeconds.toFixed(1)} s (${(fin.grabbed / fin.grabSeconds).toFixed(1)} a second), mse ${result.display_matches_page_mse}, lines ${lines.length}, link bar ${bar ? bar.seen : "not checked"}`);
  }
  writeJson(path.join(motionDir, `${group.id}.json`), group);
  // A last look: nothing that opens a door may be in any file written here.
  const bad = [];
  for (const file of fs.readdirSync(motionDir).filter((name) => name.startsWith(`${prefix}f-majlis`) && name.endsWith(".json"))) {
    const text = fs.readFileSync(path.join(motionDir, file), "utf8");
    if ((room.token && text.includes(room.token)) || /sb_publishable_|sb_secret_|eyJ[A-Za-z0-9_-]{20,}\.|apikey=[A-Za-z0-9]/.test(text) || /https:\/\/(?!\[account\])[a-z0-9-]+--[a-z0-9-]+\.modal\.run/i.test(text)) bad.push(file);
  }
  if (bad.length) throw new Error("A KEY OR A TOKEN IS IN: " + bad.join(", ") + ". Do not deliver these files.");
  return group;
}

if (require.main === module) {
  (async () => {
    fs.mkdirSync(motionDir, { recursive: true });
    const take = await majlisTake();
    console.log(`recorded. room: ${JSON.stringify(take.record.room)}${take.failure ? " TAKE FAILED: " + scrub(take.failure.message) : ""}`);
    if (process.env.SKIP_FINISH === "1") return;
    const group = await finish(take);
    console.log(`written: ${group.id}.json, ${group.frames} frames, ${group.seconds} s`);
    if (take.failure) process.exit(1);
  })().catch((error) => {
    console.error("FAILED", scrub(error.stack || error));
    process.exit(1);
  });
}

module.exports = { majlisTake, finish };
