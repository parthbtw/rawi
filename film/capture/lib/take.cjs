// One recorded take: a phone window, a start state, a recording, a list of
// actions, and a file with every event's time counted from the first frame.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { BASE, sleep, settle, writeJson } = require("./phone.cjs");
const screen = require("./screen.cjs");
const { watcher } = require("./watch.cjs");

// The speech address holds an account name, so logs never show it.
const redact = (url) => String(url).replace(/https:\/\/[a-z0-9-]+--/i, "https://[account]--").replace(/\?.*$/, "");
// The same for any text that may quote the address, such as a console line.
const redactText = (text) => String(text).replace(/https:\/\/[a-z0-9-]+--/gi, "https://[account]--");

const SPEECH_LABEL = {
  live: "live",
  hang: "blocked (calls left unanswered, so the page shows its waking state)",
  blocked: "blocked",
  rehearsal: "REHEARSAL ONLY: a stand-in server on the capture machine answered. Never part of the film.",
};

// Records one take and returns it unfinished: the raw recording is on disk
// and finish() turns it into the delivered file and its log. A session that
// holds the speech model awake records all its takes first and finishes
// them afterwards.
//
// speech: "blocked", "hang", "live", or "rehearsal" (the caller routes the
// speech calls to a stand-in in `prepare`).
async function recordTake({
  id,
  outDir,
  scale = 3,
  speech = "blocked",
  mic = null,
  lang = "en",
  shows,
  setup,
  action,
  crf = 12,
  keepRaw = false,
  pre = 1000,
  post = 800,
  extra = {},
  prepare = null,
  webAudio = false,
  blankStart = false,
}) {
  fs.mkdirSync(outDir, { recursive: true });
  const work = path.join(outDir, "_work", id);
  fs.mkdirSync(work, { recursive: true });
  const raw = path.join(work, `${id}.raw.mkv`);
  const mp4 = path.join(outDir, `${id}.mp4`);
  const events = [];
  const consoleLog = [];
  const network = [];
  const blocked = [];
  const mark = (type, data = {}) => events.push({ wall: Date.now(), type, ...data });

  const browser = await screen.launchHeaded({ scale, mic });
  const { context, page, cdp } = await screen.openPhone(browser, {
    scale,
    speech: speech === "rehearsal" ? "live" : speech,
    mic: Boolean(mic),
    log: (e) => blocked.push({ wall: Date.now(), ...e, url: redact(e.url) }),
  });
  await context.exposeBinding("__rawiCapture", (_source, json) => {
    try {
      events.push(JSON.parse(json));
    } catch {
      // Not ours.
    }
  });
  await context.addInitScript(watcher);
  if (prepare) await prepare({ context, page, cdp, mark, blocked });
  page.on("console", (m) => consoleLog.push({ wall: Date.now(), level: m.type(), text: redactText(m.text()).slice(0, 500) }));
  page.on("pageerror", (e) => consoleLog.push({ wall: Date.now(), level: "pageerror", text: redactText(e.message).slice(0, 500) }));
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) mark("nav", { to: new URL(frame.url()).pathname });
  });
  const interesting = (url) => /modal\.run|\/api\/translate|\/api\/majlis|\/api\/cards|openai/.test(url);
  const open = new Map();
  page.on("request", (r) => {
    if (!interesting(r.url())) return;
    const entry = { wall: Date.now(), event: "request", method: r.method(), url: redact(r.url()), bytes: r.postDataBuffer()?.length ?? 0 };
    if (/\/api\/translate/.test(r.url())) entry.sent = (r.postData() || "").slice(0, 4000);
    network.push(entry);
    open.set(r, entry);
  });
  page.on("requestfailed", (r) => {
    if (!interesting(r.url())) return;
    open.delete(r);
    network.push({ wall: Date.now(), event: "failed", method: r.method(), url: redact(r.url()), error: redactText(r.failure()?.errorText ?? "") });
  });
  page.on("response", async (r) => {
    if (!interesting(r.url())) return;
    open.delete(r.request());
    const entry = { wall: Date.now(), event: "response", method: r.request().method(), url: redact(r.url()), status: r.status() };
    network.push(entry);
    if (/\/health$|\/transcribe$|\/api\/translate/.test(new URL(r.url()).pathname)) {
      try {
        entry.body = redactText(await r.text()).slice(0, 6000);
      } catch {
        // Not readable; the status is enough.
      }
    }
  });
  if (webAudio) {
    // The browser's own report of audio set-up, read from outside the page.
    cdp.on("WebAudio.contextCreated", (e) => mark("audio_context", { state: e.context.contextState, rate: e.context.sampleRate }));
    cdp.on("WebAudio.contextChanged", (e) => mark("audio_context", { state: e.context.contextState, rate: e.context.sampleRate }));
    cdp.on("WebAudio.audioNodeCreated", (e) => mark("audio_node", { node: e.node.nodeType }));
    await cdp.send("WebAudio.enable");
  }

  const ctx = {
    id,
    page,
    context,
    cdp,
    browser,
    mark,
    events,
    network,
    sleep,
    BASE,
    // Speech or translation calls that have not been answered yet.
    waiting: (pattern) => [...open.values()].filter((entry) => pattern.test(entry.url)).length,
    async goto(p, opts = { waitUntil: "networkidle" }) {
      await page.goto(BASE + p, opts);
      await settle(page, 1000);
    },
    // A finger tap: down, a short hold, up. Logged with its place.
    async tapAt(x, y, what, hold = 90) {
      mark("tap", { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, what, hold_ms: hold });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, radiusX: 8, radiusY: 8, force: 0.5 }] });
      await sleep(hold);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    },
    async tap(locator, what, hold = 90) {
      const box = await locator.first().boundingBox();
      if (!box) throw new Error(`nothing to tap for ${what}`);
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await ctx.tapAt(x, y, what, hold);
      return { x, y };
    },
    // A finger drag along a straight line, eased, with a move about every
    // 60th of a second. It always lasts `ms`, however long a move takes to
    // send, so its speed is the speed asked for.
    async drag(from, to, ms, what, { ease = true, holdEnd = 0 } = {}) {
      mark("drag", { from, to, ms, what, eased: ease });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from.x, y: from.y, radiusX: 8, radiusY: 8, force: 0.5 }] });
      const t0 = Date.now();
      let moves = 0;
      for (;;) {
        const u = Math.min(1, (Date.now() - t0) / ms);
        const e = ease ? 0.5 - Math.cos(Math.PI * u) / 2 : u;
        const x = from.x + (to.x - from.x) * e;
        const y = from.y + (to.y - from.y) * e;
        const sent = Date.now();
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y, radiusX: 8, radiusY: 8, force: 0.5 }] });
        moves += 1;
        if (u >= 1) break;
        const wait = 16 - (Date.now() - sent);
        if (wait > 0) await sleep(wait);
      }
      if (holdEnd) await sleep(holdEnd);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      mark("drag_end", { what, moves });
    },
    // A finger that rests on one place for a while. A resting finger is
    // never perfectly still, so it drifts by a pixel or two (`drift` lists
    // the small moves, in CSS pixels from the place it came down, spread
    // evenly over the first half of the press).
    async press(x, y, ms, what, drift = [[1, 0], [1, 1], [2, 1], [1, 1]]) {
      mark("press", { x, y, ms, what, drift });
      const touch = (type, dx = 0, dy = 0) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x: x + dx, y: y + dy, radiusX: 8, radiusY: 8, force: 0.5 }] });
      const t0 = Date.now();
      await touch("touchStart");
      for (let i = 0; i < drift.length; i += 1) {
        const due = t0 + ((i + 1) * ms) / (2 * (drift.length + 1));
        const wait = due - Date.now();
        if (wait > 0) await sleep(wait);
        await touch("touchMove", drift[i][0], drift[i][1]);
      }
      const left = t0 + ms - Date.now();
      if (left > 0) await sleep(left);
      await touch("touchEnd");
      mark("press_end", { what });
    },
    // Typing into the field that has the focus, one key at a time.
    async type(text, what, delay = 85) {
      mark("type", { text, what, ms_per_key: delay });
      await page.keyboard.type(text, { delay });
      mark("type_end", { what });
    },
  };

  let failure = null;
  let recorder = null;
  let stopped = null;
  let cal = null;
  let pageUrl = null;
  let actionResult = null;
  try {
    if (lang === "ar") {
      await ctx.goto("/more");
      // A finger tap, not a mouse click: see linkBar below.
      await page.locator('button[role="radio"][lang="ar"]').first().tap();
      await page.waitForFunction(() => document.documentElement.lang === "ar", null, { timeout: 15_000 });
      await settle(page, 500);
    }
    await setup(ctx);
    cal = await screen.calibrate(page, scale, work);
    // A take that begins on an empty page is checked on its last screen
    // instead: white against white would prove nothing.
    if (!blankStart && (cal.mse === null || cal.mse > 6)) throw new Error(`the display does not match the page (mse ${cal.mse})`);
    recorder = screen.startRecording(raw, cal.region);
    // ffmpeg needs a moment before its first frame.
    for (let i = 0; i < 40 && !(fs.existsSync(raw) && fs.statSync(raw).size > 1000); i += 1) await sleep(100);
    await sleep(pre);
    mark("action_start");
    actionResult = (await action(ctx)) ?? null;
    mark("action_end");
    await sleep(post);
    stopped = await recorder.stop();
    recorder = null;
    pageUrl = new URL(page.url());
    if (blankStart) {
      cal = await screen.calibrate(page, scale, work);
      if (cal.mse === null || cal.mse > 6) throw new Error(`the display does not match the page at the end of the take (mse ${cal.mse})`);
    }
  } catch (error) {
    failure = error;
  } finally {
    if (recorder) stopped = await recorder.stop().catch(() => null);
    await browser.close().catch(() => {});
  }
  if (failure && !fs.existsSync(raw)) throw failure;

  // Turns the raw recording into the delivered file and writes its log.
  const finish = async () => {
    const fin = await screen.finalize(raw, mp4, { crf, size: { w: 390 * scale, h: 844 * scale } });
    const measured = screen.length(mp4);
    if (measured.frames !== fin.slots) throw new Error(`${path.basename(mp4)} has ${measured.frames} frames, the recording fills ${fin.slots}`);
    const repeats = screen.judder(mp4, work);
    const bar = linkBar(mp4);
    const t = (wall) => Math.round(wall - fin.firstFrameWall) / 1000;
    const timed = events.map(({ wall, ...rest }) => ({ t: t(wall), ...rest })).sort((a, b) => a.t - b.t);
    const result = {
      id,
      file: path.basename(mp4),
      kind: "motion",
      method: "real_time",
      how: "A real Chromium window on a virtual display, read by ffmpeg 120 times a second while the page ran at its true speed. Every picture the browser drew sits at its true time on the 60 fps timeline (see placing). Not retimed, not cut.",
      pixels: `${390 * scale} x ${844 * scale}`,
      scale,
      page: pageUrl ? pageUrl.origin + pageUrl.pathname : null,
      language: lang,
      shows,
      recorded_utc: new Date(fin.firstFrameWall).toISOString(),
      speech_service: SPEECH_LABEL[speech] ?? speech,
      fps: 60,
      frames: measured.frames,
      seconds: measured.seconds,
      ...screen_numbers(fin),
      placing: fin.placing,
      repeated_frames_in_motion: repeats,
      display_matches_page_mse: cal ? cal.mse : null,
      browser_link_bar: bar,
      encoder_errors: stopped && stopped.errors ? stopped.errors.slice(0, 300) : "",
      take_failed: failure ? redactText(failure.message || failure).slice(0, 400) : null,
      events: timed.filter((e) => e.t >= -0.05),
      events_before_first_frame: timed.filter((e) => e.t < -0.05),
    };
    result.network = network.map(({ wall, ...rest }) => ({ t: t(wall), ...rest }));
    result.console = consoleLog.map(({ wall, ...rest }) => ({ t: t(wall), ...rest }));
    result.blocked = blocked.map(({ wall, ...rest }) => ({ t: t(wall), ...rest }));
    result.first_frame_wall_ms = fin.firstFrameWall;
    Object.assign(result, typeof extra === "function" ? extra(result, actionResult) : extra);
    writeJson(path.join(outDir, `${id}.json`), result);
    if (!keepRaw) fs.rmSync(raw, { force: true });
    return result;
  };
  return { id, raw, failure, finish, actionResult };
}

// A desktop browser draws the address of a link in a small bar at the bottom
// left of its window while its mouse rests on that link. A phone has no such
// bar, so a take that shows it must be recorded again. The steps before a
// recording use finger taps for that reason; this looks at the file itself.
function linkBar(mp4) {
  const run = spawnSync("python3", [path.join(__dirname, "..", "check-link-bar.py"), mp4], { encoding: "utf8" });
  try {
    const found = JSON.parse(run.stdout.trim().split("\n")[0]);
    return { seen: found.link_bar_seen, at_seconds: found.at_seconds, how: "check-link-bar.py reads the bottom left corner four times a second." };
  } catch {
    return { seen: null, error: String(run.stderr || run.error || "no answer").trim().slice(-200) };
  }
}

// The numbers that say how smooth a take is, counted in the lossless
// recording and not in the delivered file.
function screen_numbers(fin) {
  return {
    measured_new_frames_per_second: fin.moving.new_pictures_per_second,
    measured_how: "Counted in the lossless recording. Over the stretches where the picture moves (a new picture within four frames of the one before): new pictures a second. 60 means every frame of those stretches shows a new picture.",
    moving_frames: fin.moving.slots,
    moving_frames_without_a_new_picture: fin.moving.slots_without_a_new_picture,
    new_pictures_by_second: fin.pictures_by_second,
    pictures_the_browser_drew: fin.new_pictures,
  };
}

async function runTake(options) {
  const take = await recordTake(options);
  if (take.failure) {
    fs.rmSync(take.raw, { force: true });
    throw take.failure;
  }
  return await take.finish();
}

module.exports = { recordTake, runTake, redact, redactText, screen_numbers, linkBar };
