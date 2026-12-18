// Groups C and D: the one session that needs the live speech model.
//
//   node cd-session.cjs <out dir> <live|rehearsal> <audio dir> <plan>
//
// plan: names from PLAN below, separated by commas, run in that order.
//
// "live" reaches the real speech model and the real translation route. It is
// one speech wake: the model is woken once, before any recording, and every
// take follows while it is awake. "rehearsal" runs the same steps with the
// speech calls answered by the stand-in server on this machine and the
// English answered by this script, so the steps can be tried without a wake.
// A rehearsal is never delivered.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { BASE, launch, newPhone, settle, sleep, writeJson } = require("./lib/phone.cjs");
const { recordTake, redact, redactText } = require("./lib/take.cjs");
const { micProbe } = require("./lib/micprobe.cjs");

const [OUT, MODE, AUDIO, PLAN_ARG] = process.argv.slice(2);
if (!OUT || !["live", "rehearsal"].includes(MODE) || !AUDIO || !PLAN_ARG) {
  console.error("usage: node cd-session.cjs <out dir> <live|rehearsal> <audio dir> <plan>");
  process.exit(2);
}
const LIVE = MODE === "live";
const PROBE = process.env.MIC_PROBE === "1";
if (LIVE && PROBE) throw new Error("the microphone probe is for rehearsals only");
const STUB = process.env.STUB || "http://127.0.0.1:8000";
const prefix = LIVE ? "" : "rehearsal-";
const motionDir = path.join(OUT, "motion");

// How long before the page says "Listening" the fed file starts to play, in
// milliseconds, and how sure that is. Measured in rehearsal with test tones
// through the stand-in server (calibrate2, calibrate3): the first sample of
// the file reached the page between 16 ms before and 7 ms after the page
// said Listening, at both sizes.
const MIC_ZERO_BEFORE_LISTENING_MS = Number(process.env.MIC_ZERO_BEFORE_LISTENING_MS ?? "0");
const MIC_ZERO_SPREAD_MS = Number(process.env.MIC_ZERO_SPREAD_MS ?? "20");

const sha256 = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const micFile = (name) => {
  const wav = path.join(AUDIO, `${name}.wav`);
  const about = JSON.parse(fs.readFileSync(path.join(AUDIO, `${name}.json`), "utf8"));
  return { wav, about: { ...about, sha256: sha256(wav) } };
};

// Rehearsal only: the speech calls go to the stand-in server on this
// machine and the English is made up here. Nothing reaches the live speech
// service or the translation service.
async function rehearsalRoutes(context) {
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

// A tripwire for the card maker: if anything ever tried to publish a card,
// the call would be refused and the take thrown away. It must never fire.
async function neverPublish(context, tripped) {
  await context.route(
    (url) => url.pathname.startsWith("/api/cards"),
    async (route) => {
      const method = route.request().method();
      if (method === "GET" || method === "HEAD") return route.continue();
      tripped.push({ wall: Date.now(), method, url: redact(route.request().url()) });
      await route.abort();
    },
  );
}

const READY = () => {
  const status = document.querySelector('[data-testid="listen-status"]');
  return Boolean(status && status.dataset.activity === "ready");
};

// What the take has shown so far, read from the observer's events and the
// network log in this script. The page is not asked anything while it runs.
function follow(ctx) {
  let cursor = 0;
  const seen = { activity: null, listeningWall: null, lastWall: null, lastEnglishWall: null, lastLineWall: null, lines: 0, english: 0, micNodeWall: null };
  return () => {
    for (; cursor < ctx.events.length; cursor += 1) {
      const event = ctx.events[cursor];
      if (event.type === "status" && event.testid === "listen-status" && event.attribute === "data-activity") {
        seen.activity = event.value;
        if (/^(listening|hearing|captioning)$/.test(event.value) && seen.listeningWall === null) seen.listeningWall = event.wall;
        seen.lastWall = event.wall;
      } else if (event.type === "line") {
        seen.lines += 1;
        seen.lastLineWall = event.wall;
        seen.lastWall = event.wall;
      } else if (event.type === "english") {
        if (event.state === "ready") {
          seen.english += 1;
          seen.lastEnglishWall = event.wall;
        }
        seen.lastWall = event.wall;
      } else if (event.type === "audio_node" && /MediaStream/.test(event.node) && seen.micNodeWall === null) {
        seen.micNodeWall = event.wall;
      }
    }
    return seen;
  };
}

// The Listen part of a take, from the tap on Start to the tap on Stop.
// hold: how long the take runs on with nothing tapped, in seconds after the
// last line (afterLastLine) and after the fed speech ends (afterSpeech),
// whichever is later; stop: false ends the recording with Listen still on.
async function listen(ctx, mic, hold = {}) {
  const { afterLastLine = 4, afterSpeech = 9, stop = true } = hold;
  const page = ctx.page;
  const look = follow(ctx);
  await page.waitForFunction(READY, null, { timeout: 90_000, polling: 100 });
  ctx.mark("listen_ready_seen");
  await sleep(1500);
  await ctx.tap(page.getByRole("button", { name: "Start listening" }), "Start listening (Listen)");
  // The microphone opens and the fed file starts to play.
  const tapped = Date.now();
  while (look().listeningWall === null && Date.now() - tapped < 20_000) await sleep(20);
  const opened = look().listeningWall ?? tapped;
  const speechEnd = mic.about.clips[mic.about.clips.length - 1].to_s;
  const audioOver = opened + (speechEnd + 1.5) * 1000;
  const giveUp = opened + (speechEnd + 45) * 1000;
  // Until the fed speech is over and every caption and English line is in.
  for (;;) {
    const now = Date.now();
    const seen = look();
    const waiting = ctx.waiting(/transcribe|translate/);
    const busy = waiting > 0 || /hearing|captioning|starting|waking/.test(seen.activity || "");
    const quietFor = now - Math.max(seen.lastWall ?? 0, opened);
    if (now > audioOver && !busy && seen.lines > 0 && quietFor >= 1500) break;
    if (now > audioOver + 6000 && seen.lines === 0 && !busy) {
      ctx.mark("no_caption_came");
      break;
    }
    if (now > giveUp) {
      ctx.mark("gave_up_waiting", { waiting, activity: seen.activity });
      break;
    }
    await sleep(50);
  }
  const seen = look();
  const last = Math.max(seen.lastEnglishWall ?? 0, seen.lastLineWall ?? 0);
  // The take runs on with nothing tapped.
  const holdUntil = Math.max(last + afterLastLine * 1000, opened + (speechEnd + afterSpeech) * 1000);
  if (holdUntil > Date.now()) await sleep(holdUntil - Date.now());
  ctx.mark("hold_done", { after_last_line_ms: Date.now() - last });
  // What the screen holds at the end of the hold, read once.
  const atEnd = await page.evaluate(() => ({
    status: document.querySelector('[data-testid="listen-status"]')?.innerText.trim() ?? null,
    lines: [...document.querySelectorAll('[data-testid="listen-line"]')].map((line) => ({
      line: line.getAttribute("data-listen-line"),
      english_state: line.getAttribute("data-english"),
      arabic: line.querySelector('p[lang="ar"]')?.innerText.trim() ?? null,
      english: line.querySelector('[lang="en"]')?.innerText.trim() ?? null,
      heritage_words: [...line.querySelectorAll("[data-term-id]")].map((word) => ({ text: word.textContent, term: word.getAttribute("data-term-id") })),
    })),
    passport_count: document.querySelector('[data-testid="listen-passport"]')?.getAttribute("data-count") ?? null,
    notes: [...document.querySelectorAll('[role="status"], [role="alert"]')].map((note) => note.innerText.trim()).filter(Boolean),
    missed: document.querySelectorAll('[data-testid="listen-missed"]').length,
  }));
  if (stop) {
    await ctx.tap(page.getByRole("button", { name: "Stop", exact: true }), "Stop (Listen)");
    await sleep(2500);
  }
  return { opened, atEnd };
}

function micRecord(result, mic, opened) {
  const t = (wall) => Math.round(wall - result.first_frame_wall_ms) / 1000;
  const listening = result.events.find((e) => e.type === "status" && e.testid === "listen-status" && e.value === "listening");
  const node = result.events.find((e) => e.type === "audio_node" && /MediaStream/.test(e.node));
  const bursts = result.events.filter((e) => e.type === "probe_burst");
  const record = {
    fed_file: path.basename(mic.wav),
    fed_file_sha256: mic.about.sha256,
    fed_file_layout: mic.about,
    page_says_listening_t: listening ? listening.t : null,
    browser_microphone_node_t: node ? node.t : null,
  };
  if (Number.isFinite(MIC_ZERO_BEFORE_LISTENING_MS) && listening) {
    record.file_starts_t = Math.round((listening.t - MIC_ZERO_BEFORE_LISTENING_MS / 1000) * 1000) / 1000;
    record.file_starts_t_uncertainty_ms = MIC_ZERO_SPREAD_MS;
    record.file_starts_how = `The file starts to play when the browser opens the microphone. That moment is ${MIC_ZERO_BEFORE_LISTENING_MS} ms before the page first says Listening, measured in rehearsal with test tones on the same machine (see README). Speech of a clip is heard at file_starts_t plus the clip's from_s.`;
  }
  if (bursts.length) record.probe_bursts_t = bursts.map((b) => Math.round(b.heard_wall - result.first_frame_wall_ms) / 1000);
  void opened;
  void t;
  return record;
}

function listenTake({ key, id, from, scale, micName, shows, hold = {} }) {
  return async (suffix = "") => {
    const mic = micFile(micName);
    return recordTake({
      id: prefix + id + suffix,
      outDir: motionDir,
      scale,
      speech: LIVE ? "live" : "rehearsal",
      mic: mic.wav,
      webAudio: true,
      keepRaw: true,
      // The 3x recording starts about a second later than the 2x one, so the
      // first screen is held as long in both.
      pre: scale === 3 ? 1300 : 300,
      shows,
      prepare: async ({ context }) => {
        if (!LIVE) await rehearsalRoutes(context);
        if (PROBE) await context.addInitScript(micProbe);
      },
      setup: async (ctx) => {
        if (from === "welcome") {
          await ctx.goto("/", { waitUntil: "networkidle" });
        } else {
          await ctx.goto("/listen", { waitUntil: "networkidle" });
          await ctx.page.waitForFunction(READY, null, { timeout: 90_000, polling: 100 });
        }
        await sleep(1200);
      },
      action: async (ctx) => {
        if (from === "welcome") {
          await sleep(500);
          await ctx.tap(ctx.page.getByRole("link", { name: "Start listening" }), "Start listening (Welcome)");
          await ctx.page.waitForURL(/\/listen$/, { timeout: 30_000 });
        }
        return listen(ctx, mic, hold);
      },
      extra: (result, outcome) => ({
        take: key,
        microphone: micRecord(result, mic, outcome?.opened),
        screen_at_end_of_hold: outcome?.atEnd ?? null,
        microphone_permission: "Granted before the take, as on a phone that has used Rawi before, so the page does not show the line that the phone will ask for the microphone.",
      }),
    });
  };
}

// Group D: the Voice card maker with the stall kind, the example stall's
// computer voice through the microphone, the words the model wrote, the
// details, and the last screen. The publish button is never tapped.
function makerTake({ key, id, scale }) {
  return async (suffix = "") => {
    const mic = micFile("maker-mic");
    const tripped = [];
    return recordTake({
      id: prefix + id + suffix,
      outDir: motionDir,
      scale,
      speech: LIVE ? "live" : "rehearsal",
      mic: mic.wav,
      webAudio: true,
      keepRaw: true,
      shows: "Voice card maker: the stall kind is chosen, the example stall's computer voice is recorded through the microphone, Stop, the words the speech model wrote, then the details with the example stall's name, what it sells and its place, the WhatsApp field left empty, and the consent with the publish button. The publish button is never tapped: no card is made.",
      prepare: async ({ context }) => {
        if (!LIVE) await rehearsalRoutes(context);
        await neverPublish(context, tripped);
      },
      setup: async (ctx) => {
        await ctx.goto("/card/new", { waitUntil: "networkidle" });
        await sleep(1500);
      },
      action: async (ctx) => {
        const page = ctx.page;
        const look = follow(ctx);
        const step = (name) => page.waitForFunction((wanted) => document.querySelector("[data-step]")?.getAttribute("data-step") === wanted, name, { timeout: 90_000, polling: 100 });
        // A slow finger scroll that brings a point of the page to a height.
        const scrollBy = async (distance, what) => {
          if (Math.abs(distance) < 8) return;
          const from = { x: 300, y: distance > 0 ? 640 : 300 };
          const to = { x: 300, y: from.y - distance };
          await ctx.drag(from, to, Math.max(900, Math.abs(distance) * 7), what);
          await sleep(350);
        };
        const bring = async (locator, wantedY, what) => {
          const box = await locator.first().boundingBox();
          if (!box) throw new Error(`nothing to scroll to for ${what}`);
          let left = box.y + box.height / 2 - wantedY;
          while (left > 24) {
            const part = Math.min(left, 330);
            await scrollBy(part, what);
            const now = await locator.first().boundingBox();
            const moved = box.y - now.y;
            if (moved < 4) break; // the end of the page
            left = now.y + now.height / 2 - wantedY;
            box.y = now.y;
          }
        };

        await sleep(1500);
        await ctx.tap(page.locator('button[data-value="stall"]'), "A card for my business or stall");
        await sleep(1500);
        // The start button sits just under the fold once the stall kind is chosen.
        await bring(page.getByRole("button", { name: "Start recording" }), 700, "scroll down to Start recording");
        await sleep(900);
        await ctx.tap(page.getByRole("button", { name: "Start recording" }), "Start recording");
        const tapped = Date.now();
        while (look().micNodeWall === null && Date.now() - tapped < 15_000) await sleep(20);
        const opened = look().micNodeWall ?? tapped;
        const speechEnd = mic.about.clips[0].to_s;
        const stopAt = opened + (speechEnd + 0.9) * 1000;
        if (stopAt > Date.now()) await sleep(stopAt - Date.now());
        await ctx.tap(page.getByRole("button", { name: "Stop recording" }), "Stop recording");
        await step("check");
        ctx.mark("check_step");
        // The words the model wrote: hold, then scroll slowly to the end.
        await sleep(3000);
        await bring(page.getByRole("button", { name: "Next", exact: true }), 700, "scroll through the lines");
        await sleep(3200);
        const wrote = await page.evaluate(() => [...document.querySelectorAll('ol li p[lang="ar"]')].map((p) => p.innerText.trim()));
        await ctx.tap(page.getByRole("button", { name: "Next", exact: true }), "Next");
        await step("details");
        ctx.mark("details_step");
        await sleep(1800);
        await ctx.tap(page.locator("#card-name"), "Business or stall name field");
        await sleep(500);
        await ctx.type("Example date stall", "the example stall's name");
        await sleep(600);
        await ctx.tap(page.locator("#card-offer"), "What you sell or make field");
        await sleep(500);
        await ctx.type("Fresh dates and date syrup", "what the example stall sells");
        await sleep(600);
        await ctx.tap(page.locator("#card-place"), "Place field");
        await sleep(500);
        await ctx.type("Liwa", "the example stall's place");
        await sleep(300);
        // The WhatsApp field is tapped and left empty: no number is typed.
        await ctx.tap(page.locator("#card-whatsapp"), "WhatsApp number field (left empty)");
        await sleep(1800);
        await bring(page.locator("#card-whatsapp"), 330, "scroll to the WhatsApp field");
        await sleep(2600);
        await bring(page.locator('form button[type="submit"]'), 720, "scroll to the consent and the publish button");
        await sleep(3500);
        const fields = await page.evaluate(() => ({
          name: document.querySelector("#card-name")?.value ?? null,
          offer: document.querySelector("#card-offer")?.value ?? null,
          place: document.querySelector("#card-place")?.value ?? null,
          whatsapp: document.querySelector("#card-whatsapp")?.value ?? null,
          publish_button: document.querySelector('form button[type="submit"]')?.innerText.trim() ?? null,
          step: document.querySelector("[data-step]")?.getAttribute("data-step") ?? null,
        }));
        return { opened, wrote, fields };
      },
      extra: (result, outcome) => {
        const node = result.events.find((e) => e.type === "audio_node" && /MediaStream/.test(e.node));
        return {
          take: key,
          microphone: {
            fed_file: path.basename(mic.wav),
            fed_file_sha256: mic.about.sha256,
            fed_file_layout: mic.about,
            browser_microphone_node_t: node ? node.t : null,
          },
          lines_the_model_wrote: outcome?.wrote ?? null,
          fields_at_the_end: outcome?.fields ?? null,
          publish_calls_refused: tripped.length,
          published: false,
          never_published_how: "The take ends on the details step. The publish button is on screen and is never tapped. A tripwire stood ready to refuse any call that would publish a card; publish_calls_refused counts how often it fired (it must be 0).",
          typing: "Text is typed one key at a time into the focused field. This browser has no on-screen keyboard, so none is shown.",
        };
      },
    });
  };
}

const SHORT_HOLD = { afterLastLine: 26, afterSpeech: 0, stop: false };
const SHORT_SHOWS =
  "Welcome, a finger taps Start listening, Listen opens with the speech model awake, a finger taps Start listening, the start of two Mixat clips plays into the microphone, the Arabic captions and their English lines appear, then Listen runs on for 26 s with nothing tapped. The recording ends with Listen still on. One unbroken take.";

const PLAN = {
  listen2: listenTake({
    key: "listen2",
    id: "c-live-listen-en-2x",
    from: "listen",
    scale: 2,
    micName: "listen-mic",
    shows: "Listen with the speech model awake: a finger taps Start listening, two Mixat clips play into the microphone, the Arabic captions and their English lines appear, a hold, then Stop. One unbroken take.",
  }),
  listen3: listenTake({
    key: "listen3",
    id: "c-live-listen-en-3x",
    from: "listen",
    scale: 3,
    micName: "listen-mic",
    shows: "Listen with the speech model awake: a finger taps Start listening, two Mixat clips play into the microphone, the Arabic captions and their English lines appear, a hold, then Stop. One unbroken take.",
  }),
  welcome3: listenTake({
    key: "welcome3",
    id: "c-live-welcome-to-listen-en-3x",
    from: "welcome",
    scale: 3,
    micName: "listen-mic",
    shows: "Welcome, a finger taps Start listening, Listen opens with the speech model awake, a finger taps Start listening, two Mixat clips play into the microphone, the Arabic captions and their English lines appear, a hold, then Stop. One unbroken take.",
  }),
  welcome2: listenTake({
    key: "welcome2",
    id: "c-live-welcome-to-listen-en-2x",
    from: "welcome",
    scale: 2,
    micName: "listen-mic",
    shows: "Welcome, a finger taps Start listening, Listen opens with the speech model awake, a finger taps Start listening, two Mixat clips play into the microphone, the Arabic captions and their English lines appear, a hold, then Stop. One unbroken take.",
  }),
  stall3: listenTake({
    key: "stall3",
    id: "c-live-listen-stall-voice-en-3x",
    from: "listen",
    scale: 3,
    micName: "maker-mic",
    shows: "Listen with the speech model awake, hearing the example stall card's computer voice through the microphone: the Arabic captions the model writes and the English lines the app writes for them. One unbroken take.",
  }),
  stall2: listenTake({
    key: "stall2",
    id: "c-live-listen-stall-voice-en-2x",
    from: "listen",
    scale: 2,
    micName: "maker-mic",
    shows: "Listen with the speech model awake, hearing the example stall card's computer voice through the microphone: the Arabic captions the model writes and the English lines the app writes for them. One unbroken take.",
  }),
  // The shorter speech: the start of each of the two clips. The take runs on
  // for 26 s after the last English line and ends with Listen still on.
  short2a: listenTake({ key: "short2a", id: "c-live-welcome-to-listen-short-en-2x-a", from: "welcome", scale: 2, micName: "listen-mic-2", hold: SHORT_HOLD, shows: SHORT_SHOWS }),
  short2b: listenTake({ key: "short2b", id: "c-live-welcome-to-listen-short-en-2x-b", from: "welcome", scale: 2, micName: "listen-mic-2", hold: SHORT_HOLD, shows: SHORT_SHOWS }),
  short3: listenTake({ key: "short3", id: "c-live-welcome-to-listen-short-en-3x", from: "welcome", scale: 3, micName: "listen-mic-2", hold: SHORT_HOLD, shows: SHORT_SHOWS }),
  maker3: makerTake({ key: "maker3", id: "d-live-maker-stall-en-3x", scale: 3 }),
  maker2: makerTake({ key: "maker2", id: "d-live-maker-stall-en-2x", scale: 2 }),
  calibrate2: listenTake({ key: "calibrate2", id: "x-calibrate-en-2x", from: "listen", scale: 2, micName: "calibration-bursts", shows: "REHEARSAL: test tones through the microphone to measure when the fed file starts." }),
  calibrate3: listenTake({ key: "calibrate3", id: "x-calibrate-en-3x", from: "listen", scale: 3, micName: "calibration-bursts", shows: "REHEARSAL: test tones through the microphone to measure when the fed file starts." }),
};

// Wakes the speech model before anything is recorded, and takes the still
// pictures of Listen in its ready state while it is awake.
async function wake() {
  const browser = await launch();
  const log = [];
  const stills = { en: [], ar: [] };
  let version = null;
  try {
    version = browser.version();
    const { context, page } = await newPhone(browser, { speech: "live", mic: true });
    if (!LIVE) await rehearsalRoutes(context);
    page.on("request", (r) => {
      if (/modal\.run/.test(r.url())) log.push({ wall: Date.now(), event: "request", method: r.method(), url: redact(r.url()) });
    });
    page.on("response", async (r) => {
      if (!/modal\.run/.test(r.url())) return;
      const entry = { wall: Date.now(), event: "response", status: r.status(), url: redact(r.url()) };
      log.push(entry);
      try {
        entry.body = redactText(await r.text()).slice(0, 600);
      } catch {
        // The status is enough.
      }
    });
    const started = Date.now();
    await page.goto(BASE + "/listen", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(READY, null, { timeout: 300_000, polling: 100 });
    const awake = Date.now();
    console.log(`wake: Listen says ready ${((awake - started) / 1000).toFixed(1)} s after the page was opened`);
    for (const lang of ["en", "ar"]) {
      if (lang === "ar") {
        await page.goto(BASE + "/more", { waitUntil: "networkidle" });
        await settle(page, 400);
        await page.locator('button[role="radio"][lang="ar"]').first().click();
        await page.waitForFunction(() => document.documentElement.lang === "ar", null, { timeout: 15_000 });
        await page.goto(BASE + "/listen", { waitUntil: "networkidle" });
        await page.waitForFunction(READY, null, { timeout: 90_000, polling: 100 });
      }
      await settle(page, 1200);
      const file = path.join(OUT, "stills", lang, `${prefix}listen-ready.png`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      await page.screenshot({ path: file });
      stills[lang].push({
        id: `still-${lang}-listen-ready`,
        file: `stills/${lang}/${prefix}listen-ready.png`,
        kind: "still",
        method: "screenshot",
        page: BASE + "/listen",
        language: lang,
        shows: "Listen before Start with the speech model awake: it says Ready. The line that the phone will ask for the microphone shows, as on a phone that has not used Rawi yet.",
        taken_utc: new Date().toISOString(),
        speech_service: LIVE ? "live (the model was awake)" : "REHEARSAL ONLY",
        scroll_y: 0,
        passport_words: 0,
      });
    }
    await context.close();
    for (const lang of ["en", "ar"]) {
      writeJson(path.join(OUT, "stills", lang, `${prefix}stills-wake.json`), { browser: version, base: BASE, language: lang, entries: stills[lang], problems: [], blocked: [] });
    }
    writeJson(path.join(motionDir, `${prefix}wake-log.json`), {
      what: "The wake before any recording: Listen was opened once and left until it said Ready.",
      mode: MODE,
      opened_utc: new Date(started).toISOString(),
      ready_after_seconds: Math.round(awake - started) / 1000,
      speech_calls: log.map(({ wall, ...rest }) => ({ t: Math.round(wall - started) / 1000, ...rest })),
    });
  } finally {
    await browser.close().catch(() => {});
  }
}

(async () => {
  fs.mkdirSync(motionDir, { recursive: true });
  const plan = PLAN_ARG.split(",").map((name) => name.trim()).filter(Boolean);
  for (const name of plan) if (name !== "wake" && !PLAN[name]) throw new Error(`unknown take ${name}`);
  const session = { mode: MODE, started_utc: new Date().toISOString(), order: [], failures: [] };
  const recorded = [];
  // What a take showed, from what its action read off the screen at the end.
  const summary = (take) => {
    const out = take.actionResult || {};
    if (out.atEnd) {
      const lines = out.atEnd.lines || [];
      return { lines: lines.length, english: lines.filter((line) => line.english).length, notes: out.atEnd.notes, missed: out.atEnd.missed };
    }
    if (out.wrote) return { lines: out.wrote.length, step: out.fields?.step ?? null };
    return { lines: 0 };
  };
  const steps = plan.map((name) => ({ name, suffix: "" }));
  for (let index = 0; index < steps.length; index += 1) {
    const { name, suffix } = steps[index];
    const begun = Date.now();
    try {
      if (name === "wake") {
        await wake();
        session.order.push({ step: "wake", started_utc: new Date(begun).toISOString(), seconds: (Date.now() - begun) / 1000 });
        continue;
      }
      const take = await PLAN[name](suffix);
      const saw = summary(take);
      recorded.push({ name: name + suffix, take });
      session.order.push({ step: name + suffix, id: take.id, started_utc: new Date(begun).toISOString(), seconds: (Date.now() - begun) / 1000, saw, failed: take.failure ? redactText(take.failure.message || take.failure).slice(0, 300) : null });
      console.log(`${name}${suffix}: recorded in ${((Date.now() - begun) / 1000).toFixed(1)} s, saw ${JSON.stringify(saw)}${take.failure ? " FAILED: " + redactText(take.failure.message) : ""}`);
      // One more try, in the same wake, if a take broke or showed no caption.
      // Both recordings are kept and the session file says so.
      if ((take.failure || saw.lines === 0) && suffix === "") {
        steps.splice(index + 1, 0, { name, suffix: "-again" });
        session.retries = [...(session.retries || []), { step: name, why: take.failure ? "the take broke: " + redactText(take.failure.message || take.failure).slice(0, 200) : "the take showed no caption" }];
      }
    } catch (error) {
      const message = redactText(error.message || error);
      session.failures.push({ step: name + suffix, error: message.slice(0, 400) });
      session.order.push({ step: name + suffix, started_utc: new Date(begun).toISOString(), seconds: (Date.now() - begun) / 1000, failed: message.slice(0, 300) });
      console.log(`${name}${suffix}: FAILED before a recording existed: ${message}`);
      if (name === "wake") {
        // Without a model that says Ready there is nothing to record.
        console.log("the speech model did not come up; stopping here with nothing recorded");
        break;
      }
    }
  }
  session.speech_last_needed_utc = new Date().toISOString();
  console.log("all takes recorded; the speech model is no longer needed. Writing the files.");
  for (const { name, take } of recorded) {
    if (process.env.SKIP_FINISH === "1") continue;
    try {
      const result = await take.finish();
      const lines = result.events.filter((e) => e.type === "line").length;
      const english = result.events.filter((e) => e.type === "english" && e.state === "ready").length;
      console.log(`${name}: ${result.file} ${result.frames} frames ${result.seconds} s, new frames a second ${result.measured_new_frames_per_second} (best ${result.measured_new_frames_per_second_best}), mse ${result.display_matches_page_mse}, repeats in motion ${result.repeated_frames_in_motion ? result.repeated_frames_in_motion.whole_picture_repeats : "?"} of ${result.repeated_frames_in_motion ? result.repeated_frames_in_motion.frames_with_motion : "?"}, line events ${lines}, English ${english}${result.take_failed ? ", TAKE FAILED: " + result.take_failed : ""}`);
    } catch (error) {
      session.failures.push({ step: name, error: "finish: " + String(error.message || error).slice(0, 400) });
      console.log(`${name}: could not be written: ${error.message}`);
    }
  }
  writeJson(path.join(motionDir, `${prefix}session-${session.started_utc.replace(/[:.]/g, "-")}.json`), session);
})().catch((error) => {
  console.error("FAILED", error);
  process.exit(1);
});
