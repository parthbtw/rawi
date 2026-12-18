// Real time recording of the live app: a real Chromium window on a virtual
// display, drawn at 2 or 3 device pixels per CSS pixel, and ffmpeg grabbing
// the page area of that display 60 times a second. Nothing is retimed: every
// grabbed frame keeps its wall clock time, and the delivered file places
// each frame at its true time on a constant 60 fps timeline.
const { chromium } = require("playwright");
const { spawn, spawnSync, execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { BASE, PHONE, SAFE_AREA, guard, sleep } = require("./phone.cjs");

const DISPLAY = process.env.CAPTURE_DISPLAY || ":99";
const SCREEN = { width: 1200, height: 2900 };
// Height of the browser's own bars above the page, in CSS pixels. Checked
// against a screenshot of the page before every recording (see calibrate).
const BARS_DIP = 87;

function ensureDisplay() {
  const running = spawnSync("pgrep", ["-f", `Xvfb ${DISPLAY}`]).status === 0;
  if (running) return;
  const child = spawn("Xvfb", [DISPLAY, "-screen", "0", `${SCREEN.width}x${SCREEN.height}x24`, "-nolisten", "tcp"], { detached: true, stdio: "ignore" });
  child.unref();
  spawnSync("sleep", ["1"]);
}

async function launchHeaded({ scale = 3, mic = null, args = [], position = "0,0" } = {}) {
  ensureDisplay();
  const all = [`--force-device-scale-factor=${scale}`, `--window-position=${position}`, "--autoplay-policy=no-user-gesture-required", ...args];
  if (mic) {
    all.push(
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      `--use-file-for-fake-audio-capture=${path.resolve(mic)}%noloop`,
    );
  }
  const local = /^http:\/\/(localhost|127\.0\.0\.1)/.test(BASE);
  return chromium.launch({
    headless: false,
    env: { ...process.env, DISPLAY },
    args: all,
    proxy: local || !process.env.HTTPS_PROXY ? undefined : { server: process.env.HTTPS_PROXY },
  });
}

async function openPhone(browser, { scale = 3, speech = "blocked", locale = "en-US", log, mic = false, initScript = null } = {}) {
  const context = await browser.newContext({
    viewport: PHONE,
    deviceScaleFactor: scale,
    isMobile: true,
    hasTouch: true,
    locale,
    timezoneId: "Asia/Dubai",
  });
  if (mic) await context.grantPermissions(["microphone"], { origin: BASE });
  await guard(context, speech, log);
  if (initScript) await context.addInitScript(initScript);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: SAFE_AREA });
  // Playwright sizes the window a little short for this browser's bars, so
  // the last rows of the page would fall outside it. Give the window room.
  const browserSession = await browser.newBrowserCDPSession();
  const { targetInfo } = await cdp.send("Target.getTargetInfo");
  const { windowId } = await browserSession.send("Browser.getWindowForTarget", { targetId: targetInfo.targetId });
  await browserSession.send("Browser.setWindowBounds", { windowId, bounds: { left: 0, top: 0, width: 500, height: BARS_DIP + PHONE.height + 12 } });
  await browserSession.detach().catch(() => {});
  return { context, page, cdp };
}

function grabOnce(file, region) {
  const { x, y, w, h } = region;
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "x11grab", "-draw_mouse", "0", "-video_size", `${w}x${h}`, "-i", `${DISPLAY}+${x},${y}`, "-frames:v", "1", file]);
}

// Where the page sits on the display, checked by comparing what the display
// shows with a screenshot of the page itself. Returns the region to record
// and how far the two pictures differ (0 is identical, 255 is opposite).
async function calibrate(page, scale, workDir) {
  const region = { x: 0, y: BARS_DIP * scale, w: PHONE.width * scale, h: PHONE.height * scale };
  const a = path.join(workDir, "calibrate-display.png");
  const b = path.join(workDir, "calibrate-page.png");
  grabOnce(a, region);
  await page.screenshot({ path: b });
  const out = spawnSync("ffmpeg", ["-loglevel", "error", "-i", a, "-i", b, "-lavfi", "[0:v][1:v]psnr=stats_file=-", "-f", "null", "-"], { encoding: "utf8" });
  const match = /mse_avg:([\d.]+)/.exec(out.stdout + out.stderr);
  const mse = match ? Number(match[1]) : null;
  return { region, mse };
}

// Starts ffmpeg on the page area. Frames are kept without loss (RGB) and
// stamped with the wall clock.
function startRecording(rawFile, region, { fps = 60 } = {}) {
  const { x, y, w, h } = region;
  const args = [
    "-y", "-loglevel", "error",
    "-f", "x11grab", "-draw_mouse", "0", "-framerate", String(fps),
    "-use_wallclock_as_timestamps", "1",
    "-video_size", `${w}x${h}`, "-i", `${DISPLAY}+${x},${y}`,
    "-c:v", "libx264rgb", "-preset", "ultrafast", "-qp", "0", "-g", String(fps),
    "-fps_mode", "passthrough", "-copyts",
    rawFile,
  ];
  const child = spawn("ffmpeg", args, { stdio: ["pipe", "ignore", "pipe"] });
  let errors = "";
  child.stderr.on("data", (d) => (errors += d));
  const done = new Promise((resolve) => child.on("exit", (code) => resolve({ code, errors })));
  return {
    startedWall: Date.now(),
    async stop() {
      child.stdin.write("q");
      child.stdin.end();
      const result = await done;
      return result;
    },
  };
}

// Wall clock time of every grabbed frame, in milliseconds.
function frameTimes(rawFile) {
  const out = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "packet=pts_time", "-of", "csv=p=0", rawFile], { maxBuffer: 1 << 28 }).toString();
  return out.split("\n").map((l) => l.trim().replace(/,$/, "")).filter(Boolean).map((s) => Math.round(Number(s) * 1000));
}

// The delivered file: H.264, yuv420p, constant 60 fps, a keyframe every 30
// frames, no audio. Each grabbed frame lands on the 60 fps slot nearest to
// its true time; nothing is sped up, slowed down or cut.
function finalize(rawFile, mp4File, { fps = 60, crf = 12, from = null, to = null } = {}) {
  const times = frameTimes(rawFile);
  const first = times[0];
  const trim = [];
  if (from !== null) trim.push("-ss", String(from));
  if (to !== null) trim.push("-to", String(to));
  const filter = `setpts=PTS-STARTPTS,fps=${fps},scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p`;
  execFileSync("ffmpeg", [
    "-y", "-loglevel", "error", "-i", rawFile, ...trim,
    "-vf", filter,
    "-c:v", "libx264", "-preset", "medium", "-crf", String(crf),
    "-g", "30", "-keyint_min", "1", "-bf", "2",
    "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
    "-movflags", "+faststart", "-an", "-fps_mode", "cfr", "-r", String(fps),
    mp4File,
  ], { maxBuffer: 1 << 26 });
  return { firstFrameWall: first, grabbed: times.length, grabSeconds: (times[times.length - 1] - first) / 1000 };
}

// How many frames of the delivered file differ from the frame before.
function measure(mp4File, fps = 60) {
  const out = execFileSync("ffmpeg", ["-loglevel", "error", "-i", mp4File, "-f", "framemd5", "-"], { maxBuffer: 1 << 28 }).toString();
  const hashes = out.split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split(",").pop().trim());
  let changes = 0;
  const perSecond = [];
  for (let i = 1; i < hashes.length; i += 1) {
    if (hashes[i] !== hashes[i - 1]) {
      changes += 1;
      const s = Math.floor(i / fps);
      perSecond[s] = (perSecond[s] || 0) + 1;
    }
  }
  for (let s = 0; s < Math.ceil(hashes.length / fps); s += 1) perSecond[s] = perSecond[s] || 0;
  const busy = perSecond.filter((n) => n >= fps / 4);
  return {
    frames: hashes.length,
    seconds: Math.round((hashes.length / fps) * 1000) / 1000,
    new_frames: changes + 1,
    new_frames_per_second_while_moving: busy.length ? Math.round((busy.reduce((a, b) => a + b, 0) / busy.length) * 10) / 10 : 0,
    new_frames_per_second_best: perSecond.length ? Math.max(...perSecond) : 0,
    new_frames_by_second: perSecond,
  };
}

module.exports = { DISPLAY, BARS_DIP, ensureDisplay, launchHeaded, openPhone, calibrate, startRecording, frameTimes, finalize, measure, grabOnce, sleep };
