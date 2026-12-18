// One recorded take: a phone window, a start state, a recording, a list of
// actions, and a file with every event's time counted from the first frame.
const fs = require("node:fs");
const path = require("node:path");
const { BASE, sleep, settle, writeJson } = require("./phone.cjs");
const screen = require("./screen.cjs");
const { watcher } = require("./watch.cjs");

const redact = (url) => String(url).replace(/https:\/\/[a-z0-9-]+--/i, "https://[account]--").replace(/\?.*$/, "");

async function runTake({ id, outDir, scale = 3, speech = "blocked", mic = null, lang = "en", shows, setup, action, crf = 12, keepRaw = false, pre = 1000, post = 800, extra = {} }) {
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
  const { context, page, cdp } = await screen.openPhone(browser, { scale, speech, mic: Boolean(mic), log: (e) => blocked.push({ wall: Date.now(), ...e, url: redact(e.url) }) });
  await context.exposeBinding("__rawiCapture", (_source, json) => {
    try {
      events.push(JSON.parse(json));
    } catch {
      // Not ours.
    }
  });
  await context.addInitScript(watcher);
  page.on("console", (m) => consoleLog.push({ wall: Date.now(), level: m.type(), text: m.text().slice(0, 500) }));
  page.on("pageerror", (e) => consoleLog.push({ wall: Date.now(), level: "pageerror", text: String(e.message).slice(0, 500) }));
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) mark("nav", { to: new URL(frame.url()).pathname });
  });
  const interesting = (url) => /modal\.run|\/api\/translate|\/api\/majlis|\/api\/cards|openai/.test(url);
  page.on("request", (r) => {
    if (interesting(r.url())) network.push({ wall: Date.now(), event: "request", method: r.method(), url: redact(r.url()), bytes: r.postDataBuffer()?.length ?? 0 });
  });
  page.on("response", async (r) => {
    if (!interesting(r.url())) return;
    const entry = { wall: Date.now(), event: "response", method: r.request().method(), url: redact(r.url()), status: r.status() };
    network.push(entry);
    if (/\/health$|\/transcribe$|\/api\/translate/.test(new URL(r.url()).pathname)) {
      try {
        entry.body = (await r.text()).slice(0, 4000);
      } catch {
        // Not readable; the status is enough.
      }
    }
  });

  const ctx = {
    page,
    context,
    cdp,
    browser,
    mark,
    events,
    network,
    sleep,
    BASE,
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
    // A finger drag along a straight line, eased, at about 60 moves a second.
    async drag(from, to, ms, what, { ease = true, holdEnd = 0 } = {}) {
      mark("drag", { from, to, ms, what, eased: ease });
      const steps = Math.max(2, Math.round(ms / 16.7));
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from.x, y: from.y, radiusX: 8, radiusY: 8, force: 0.5 }] });
      const t0 = Date.now();
      for (let i = 1; i <= steps; i += 1) {
        const u = i / steps;
        const e = ease ? 0.5 - Math.cos(Math.PI * u) / 2 : u;
        const x = from.x + (to.x - from.x) * e;
        const y = from.y + (to.y - from.y) * e;
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y, radiusX: 8, radiusY: 8, force: 0.5 }] });
        const due = t0 + (ms * i) / steps;
        const wait = due - Date.now();
        if (wait > 0) await sleep(wait);
      }
      if (holdEnd) await sleep(holdEnd);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      mark("drag_end", { what });
    },
  };

  let failure = null;
  let result = null;
  let recorder = null;
  try {
    if (lang === "ar") {
      await ctx.goto("/more");
      await page.locator('button[role="radio"][lang="ar"]').first().click();
      await page.waitForFunction(() => document.documentElement.lang === "ar", null, { timeout: 15_000 });
      await settle(page, 500);
    }
    await setup(ctx);
    const cal = await screen.calibrate(page, scale, work);
    if (cal.mse === null || cal.mse > 6) throw new Error(`the display does not match the page (mse ${cal.mse})`);
    recorder = screen.startRecording(raw, cal.region);
    // ffmpeg needs a moment before its first frame.
    for (let i = 0; i < 40 && !(fs.existsSync(raw) && fs.statSync(raw).size > 1000); i += 1) await sleep(100);
    await sleep(pre);
    mark("action_start");
    await action(ctx);
    mark("action_end");
    await sleep(post);
    const stopped = await recorder.stop();
    recorder = null;
    const fin = screen.finalize(raw, mp4, { crf });
    const measured = screen.measure(mp4);
    const t = (wall) => Math.round(wall - fin.firstFrameWall) / 1000;
    const url = new URL(page.url());
    result = {
      id,
      file: path.basename(mp4),
      kind: "motion",
      method: "real_time",
      how: `A real Chromium window on a virtual display, recorded by ffmpeg 60 times a second while the page ran at its true speed. Each frame sits at its true time on the 60 fps timeline. Not retimed, not cut.`,
      pixels: `${390 * scale} x ${844 * scale}`,
      scale,
      page: url.origin + url.pathname,
      language: lang,
      shows,
      recorded_utc: new Date(fin.firstFrameWall).toISOString(),
      speech_service: speech === "live" ? "live" : speech === "hang" ? "blocked (calls left unanswered, so the page shows its waking state)" : "blocked",
      fps: 60,
      frames: measured.frames,
      seconds: measured.seconds,
      measured_new_frames_per_second: measured.new_frames_per_second_while_moving,
      measured_new_frames_per_second_best: measured.new_frames_per_second_best,
      new_frames_by_second: measured.new_frames_by_second,
      display_matches_page_mse: cal.mse,
      encoder_errors: stopped.errors ? stopped.errors.slice(0, 300) : "",
      events: events.filter((e) => e.wall >= fin.firstFrameWall - 50).map(({ wall, ...rest }) => ({ t: t(wall), ...rest })).sort((a, b) => a.t - b.t),
      ...extra,
    };
    result.network = network.map(({ wall, ...rest }) => ({ t: t(wall), ...rest }));
    result.console = consoleLog.map(({ wall, ...rest }) => ({ t: t(wall), ...rest }));
    result.blocked = blocked.map(({ wall, ...rest }) => ({ t: t(wall), ...rest }));
    result.first_frame_wall_ms = fin.firstFrameWall;
    writeJson(path.join(outDir, `${id}.json`), result);
    if (!keepRaw) fs.rmSync(raw, { force: true });
  } catch (error) {
    failure = error;
  } finally {
    if (recorder) await recorder.stop().catch(() => {});
    await browser.close().catch(() => {});
  }
  if (failure) throw failure;
  return result;
}

module.exports = { runTake, redact };
