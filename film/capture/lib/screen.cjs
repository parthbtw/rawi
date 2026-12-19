// Real time recording of the live app: a real Chromium window on a virtual
// display, drawn at 2 or 3 device pixels per CSS pixel, and ffmpeg reading
// the page area of that display 120 times a second. Nothing is retimed:
// every picture the browser drew keeps its wall clock time, and the
// delivered file places it at that time on a constant 60 fps timeline.
const { chromium } = require("playwright");
const { spawn, spawnSync, execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { BASE, PHONE, SAFE_AREA, guard, sleep } = require("./phone.cjs");

const DISPLAY = process.env.CAPTURE_DISPLAY || ":99";
// Room for a wall of windows (the Majlis: four phones at 2x side by side and
// the big screen under them). One phone at 3x uses its top left corner.
const [SCREEN_W, SCREEN_H] = (process.env.CAPTURE_SCREEN || "4200x3100").split("x").map(Number);
const SCREEN = { width: SCREEN_W, height: SCREEN_H };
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

async function launchHeaded({ scale = 3, mic = null, args = [], position = "0,0", noTranslate = process.env.CAPTURE_NO_TRANSLATE === "1" } = {}) {
  ensureDisplay();
  const more = (process.env.CAPTURE_ARGS || "").split(" ").filter(Boolean);
  const all = [`--force-device-scale-factor=${scale}`, `--window-position=${position}`, "--autoplay-policy=no-user-gesture-required", ...more, ...args];
  if (mic) {
    all.push(
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      `--use-file-for-fake-audio-capture=${path.resolve(mic)}%noloop`,
    );
  }
  const local = /^http:\/\/(localhost|127\.0\.0\.1)/.test(BASE);
  const options = {
    headless: false,
    env: { ...process.env, DISPLAY },
    args: all,
    proxy: local || !process.env.HTTPS_PROXY ? undefined : { server: process.env.HTTPS_PROXY },
  };
  if (!noTranslate) return chromium.launch(options);
  // On an Arabic page the browser offers to translate it, in a bubble of its
  // own that sits over the top of the page area. A fresh profile whose
  // preferences turn that offer off keeps the bubble away. Nothing in the
  // page changes. The profile holds one context, made by newContext.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rawi-profile-"));
  fs.mkdirSync(path.join(dir, "Default"), { recursive: true });
  fs.writeFileSync(path.join(dir, "Default", "Preferences"), JSON.stringify({ translate: { enabled: false }, translate_blocked_languages: ["en", "ar"] }));
  let context = null;
  return {
    async newContext(contextOptions) {
      if (context) throw new Error("this browser has one profile and makes one context");
      context = await chromium.launchPersistentContext(dir, { ...options, ...contextOptions });
      return context;
    },
    newBrowserCDPSession: () => context.browser().newBrowserCDPSession(),
    version: () => (context && context.browser() ? context.browser().version() : "unknown"),
    async close() {
      await context?.close().catch(() => {});
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

// at: where the window sits on the display, in display pixels. viewport and
// mobile: a phone unless told otherwise (the Majlis big screen is a laptop
// window of 1920 by 1080).
async function openPhone(browser, { scale = 3, speech = "blocked", locale = "en-US", log, mic = false, initScript = null, at = { x: 0, y: 0 }, viewport = PHONE, mobile = true } = {}) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: scale,
    isMobile: mobile,
    hasTouch: mobile,
    locale,
    timezoneId: "Asia/Dubai",
  });
  await guard(context, speech, log);
  if (initScript) await context.addInitScript(initScript);
  // A fresh profile opens with one empty tab: use it, so the window shows
  // only the page.
  const page = context.pages().find((open) => open.url() === "about:blank") ?? (await context.newPage());
  const cdp = await context.newCDPSession(page);
  if (mobile) await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: SAFE_AREA });
  if (mic) await allowMicrophone(browser, cdp);
  // Playwright sizes the window a little short for this browser's bars, so
  // the last rows of the page would fall outside it. Give the window room.
  const browserSession = await browser.newBrowserCDPSession();
  const { targetInfo } = await cdp.send("Target.getTargetInfo");
  const { windowId } = await browserSession.send("Browser.getWindowForTarget", { targetId: targetInfo.targetId });
  await browserSession.send("Browser.setWindowBounds", { windowId, bounds: { left: Math.round(at.x / scale), top: Math.round(at.y / scale), width: Math.max(500, viewport.width + 12), height: BARS_DIP + viewport.height + 12 } });
  await browserSession.detach().catch(() => {});
  return { context, page, cdp };
}

// A phone that has used Rawi before: the microphone is allowed, and the
// screen may be kept on, as phones allow without asking. Granting only the
// microphone would refuse everything else for the site, and Listen would
// then say that the phone did not keep the screen on.
async function allowMicrophone(browser, cdp) {
  const session = await browser.newBrowserCDPSession();
  const { targetInfo } = await cdp.send("Target.getTargetInfo");
  await session.send("Browser.grantPermissions", { origin: BASE, browserContextId: targetInfo.browserContextId, permissions: ["audioCapture", "wakeLockScreen"] });
  await session.detach().catch(() => {});
}

function grabOnce(file, region) {
  const { x, y, w, h } = region;
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "x11grab", "-draw_mouse", "0", "-video_size", `${w}x${h}`, "-i", `${DISPLAY}+${x},${y}`, "-frames:v", "1", file]);
}

// Where the page sits on the display, checked by comparing what the display
// shows with a screenshot of the page itself. Returns the region to record
// and how far the two pictures differ (0 is identical, 255 is opposite).
async function calibrate(page, scale, workDir, { at = { x: 0, y: 0 }, viewport = PHONE } = {}) {
  const region = { x: at.x, y: at.y + BARS_DIP * scale, w: viewport.width * scale, h: viewport.height * scale };
  const a = path.join(workDir, "calibrate-display.png");
  const b = path.join(workDir, "calibrate-page.png");
  grabOnce(a, region);
  await page.screenshot({ path: b });
  const out = spawnSync("ffmpeg", ["-loglevel", "error", "-i", a, "-i", b, "-lavfi", "[0:v][1:v]psnr=stats_file=-", "-f", "null", "-"], { encoding: "utf8" });
  const match = /mse_avg:([\d.]+)/.exec(out.stdout + out.stderr);
  const mse = match ? Number(match[1]) : null;
  return { region, mse };
}

// Starts ffmpeg on the page area. The display is read 120 times a second,
// twice as often as the browser draws, so every picture the browser draws is
// seen at least once whatever the two clocks' phase (read at 60 it can miss
// one picture and see the next one twice). Frames are kept without loss
// (RGB) and stamped with the wall clock.
function startRecording(rawFile, region, { fps = 120 } = {}) {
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

// A checksum of every grabbed frame, to tell a new picture from a repeat.
function frameSums(rawFile) {
  const out = execFileSync("ffmpeg", ["-loglevel", "error", "-i", rawFile, "-fps_mode", "passthrough", "-f", "framecrc", "-"], { maxBuffer: 1 << 28 }).toString();
  return out.split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split(",").pop().trim());
}

// Gives every new picture its place on the 60 fps timeline.
//
// The browser draws at most one picture per screen refresh (60 a second).
// Read 120 times a second, a picture is first seen up to half a refresh
// early or late, so times alone cannot be rounded to slots: two pictures
// would sometimes land on one slot and leave the next one empty. Instead,
// pictures that follow each other within about one refresh take slots one
// after another, exactly as the screen showed them, and a slot repeats the
// picture before only where the browser really drew nothing for a refresh.
// After every such pause the place is taken from the clock again, so the
// timeline never drifts from true time.
function placeFrames(times, sums, fps) {
  const unit = 1000 / fps;
  const first = times[0];
  const pictures = [];
  for (let i = 0; i < sums.length; i += 1) {
    if (i === 0 || sums[i] !== sums[i - 1]) pictures.push({ index: i, at: (times[i] - first) / unit });
  }
  let offset = 0; // how far this run of pictures sits after its slots
  let previous = 0;
  let pauses = 0;
  let farthest = 0;
  pictures[0].slot = 0;
  for (let i = 1; i < pictures.length; i += 1) {
    const picture = pictures[i];
    const next = previous + 1;
    const late = picture.at - next - offset;
    let slot;
    if (late > 0.75) {
      // The browser drew nothing for at least one refresh.
      slot = Math.max(next, Math.round(picture.at));
      offset = picture.at - slot;
      pauses += 1;
    } else {
      slot = next;
      offset += 0.2 * late;
      if (offset > 1) {
        slot += 1;
        offset -= 1;
        pauses += 1;
      }
    }
    picture.slot = slot;
    previous = slot;
    farthest = Math.max(farthest, Math.abs(slot - picture.at) * unit);
  }
  const tail = Math.max(0, Math.round((times[times.length - 1] - first) / unit) - previous);
  // While the picture moves: the stretches where a new picture follows the
  // one before within four slots (15 pictures a second or more).
  let movingSlots = 0;
  let movingPictures = 0;
  let skipped = 0;
  const bySecond = [];
  for (let i = 0; i < pictures.length; i += 1) {
    const second = Math.floor(pictures[i].slot / fps);
    bySecond[second] = (bySecond[second] || 0) + 1;
    if (i === 0) continue;
    const gap = pictures[i].slot - pictures[i - 1].slot;
    if (gap <= 4) {
      movingSlots += gap;
      movingPictures += 1;
      skipped += gap - 1;
    }
  }
  const slots = previous + 1 + tail;
  for (let second = 0; second < Math.ceil(slots / fps); second += 1) bySecond[second] = bySecond[second] || 0;
  return {
    pictures,
    slots,
    pauses,
    farthest_from_true_time_ms: Math.round(farthest * 10) / 10,
    pictures_by_second: bySecond,
    moving: { slots: movingSlots, pictures: movingPictures, slots_without_a_new_picture: skipped, new_pictures_per_second: movingSlots ? Math.round((fps * movingPictures * 10) / movingSlots) / 10 : null },
  };
}

function once(emitter, name) {
  return new Promise((resolve) => emitter.once(name, resolve));
}

// The delivered file: H.264, yuv420p, constant 60 fps, a keyframe every 30
// frames, no audio. Every new picture is shown from its slot until the next
// new picture's slot; nothing is sped up, slowed down or cut.
//
// fromWall and toWall (wall clock, ms) keep only the slots between two
// moments, so several windows recorded at once can start and end on the
// same frame of one shared clock. grabFps: how often the display was read.
async function finalize(rawFile, mp4File, { fps = 60, crf = 12, size, fromWall = null, toWall = null, slotCount = null, grabFps = 120 } = {}) {
  const times = frameTimes(rawFile);
  const sums = frameSums(rawFile);
  if (times.length !== sums.length) throw new Error(`the recording has ${times.length} frame times and ${sums.length} frames`);
  const count = times.length;
  const placed = placeFrames(times, sums, fps);
  const unit = 1000 / fps;
  const skip = fromWall === null ? 0 : Math.max(0, Math.round((fromWall - times[0]) / unit));
  const end = toWall === null ? placed.slots : Math.max(skip, Math.min(placed.slots, Math.round((toWall - times[0]) / unit)));
  // slotCount: exactly this many frames from the start, so several windows
  // cut to one clock have the same number of frames.
  const last = slotCount === null ? end : Math.min(placed.slots, skip + slotCount);
  const repeat = new Map();
  placed.pictures.forEach((picture, i) => {
    const next = i + 1 < placed.pictures.length ? placed.pictures[i + 1].slot : placed.slots;
    const shown = Math.min(next, last) - Math.max(picture.slot, skip);
    if (shown > 0) repeat.set(picture.index, shown);
  });
  const frameBytes = size.w * size.h * 3;
  // passthrough: the frames as recorded, one for one. Without it ffmpeg may
  // repeat or drop frames to fit the frame rate it guesses for the file.
  const decoder = spawn("ffmpeg", ["-loglevel", "error", "-i", rawFile, "-fps_mode", "passthrough", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { stdio: ["ignore", "pipe", "pipe"] });
  const filter = "scale=out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p";
  const encoder = spawn("ffmpeg", [
    "-y", "-loglevel", "error",
    "-f", "rawvideo", "-pix_fmt", "rgb24", "-video_size", `${size.w}x${size.h}`, "-framerate", String(fps), "-i", "-",
    "-vf", filter,
    "-c:v", "libx264", "-preset", "medium", "-crf", String(crf),
    "-g", "30", "-keyint_min", "1", "-bf", "2",
    "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
    "-movflags", "+faststart", "-an", "-fps_mode", "cfr", "-r", String(fps),
    mp4File,
  ], { stdio: ["pipe", "ignore", "pipe"] });
  let problems = "";
  decoder.stderr.on("data", (d) => (problems += d));
  encoder.stderr.on("data", (d) => (problems += d));
  const encoded = new Promise((resolve) => encoder.on("exit", resolve));
  let index = 0;
  let filled = 0;
  let wanted = repeat.get(0) ?? 0;
  let frame = wanted ? Buffer.allocUnsafe(frameBytes) : null;
  for await (const chunk of decoder.stdout) {
    let offset = 0;
    while (offset < chunk.length) {
      const take = Math.min(chunk.length - offset, frameBytes - filled);
      if (frame) chunk.copy(frame, filled, offset, offset + take);
      filled += take;
      offset += take;
      if (filled < frameBytes) continue;
      if (frame) {
        for (let k = 0; k < wanted; k += 1) {
          if (!encoder.stdin.write(frame)) await once(encoder.stdin, "drain");
        }
      }
      index += 1;
      filled = 0;
      wanted = repeat.get(index) ?? 0;
      frame = wanted ? Buffer.allocUnsafe(frameBytes) : null;
    }
  }
  encoder.stdin.end();
  const code = await encoded;
  if (code !== 0) throw new Error(`the encoder failed (${code}): ${problems.slice(0, 400)}`);
  if (index !== count) throw new Error(`the second pass read ${index} frames, the first ${count}`);
  // The frames of the delivered file that show a new picture, counted from
  // its first frame.
  const newPictureSlots = placed.pictures.map((picture) => picture.slot - skip).filter((slot) => slot >= 0 && slot < last - skip);
  return { ...describe(times, placed, grabFps), slots: last - skip, firstFrameWall: times[0] + skip * unit, recordingFirstFrameWall: times[0], slotsCutAtStart: skip, slotsCutAtEnd: placed.slots - last, newPictureSlots };
}

// What the placing of a recording says about it.
function describe(times, placed, grabFps = 120) {
  const count = times.length;
  return {
    firstFrameWall: times[0],
    grabbed: count,
    grabSeconds: (times[count - 1] - times[0]) / 1000,
    new_pictures: placed.pictures.length,
    pictures_by_second: placed.pictures_by_second,
    moving: placed.moving,
    placing: {
      how:
        grabFps >= 120
          ? "The display was read 120 times a second, so every picture the browser drew was seen. Pictures drawn one refresh after another take 60 fps slots one after another; a slot repeats the picture before only where the browser drew nothing for a whole refresh. After each such pause the place is taken from the clock again."
          : `The display was read ${grabFps} times a second (several windows were recorded at once), so a picture the browser drew can now and then be missed and the one before it shown for two frames. Pictures seen one refresh after another take 60 fps slots one after another; after each pause the place is taken from the clock again.`,
      farthest_from_true_time_ms: placed.farthest_from_true_time_ms,
    },
  };
}

// The same facts for a recording that is already written, without writing
// it again.
function inspect(rawFile, fps = 60) {
  const times = frameTimes(rawFile);
  const sums = frameSums(rawFile);
  if (times.length !== sums.length) throw new Error(`the recording has ${times.length} frame times and ${sums.length} frames`);
  const placed = placeFrames(times, sums, fps);
  return { ...describe(times, placed), slots: placed.slots };
}

// Frames and length of a delivered file.
function length(mp4File, fps = 60) {
  const out = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-count_packets", "-show_entries", "stream=nb_read_packets", "-of", "csv=p=0", mp4File]).toString();
  const frames = Number(out.trim().replace(/,$/, ""));
  return { frames, seconds: Math.round((frames / fps) * 1000) / 1000 };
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

// The film's review tool, when it is there: it finds frames where everything
// that was moving stands still for one frame (a repeated frame in motion).
function judder(mp4File, workDir) {
  const tool = process.env.VCHECK || "/mnt/project-files/film/review/tools/vcheck.py";
  if (!fs.existsSync(tool)) return null;
  const out = path.join(workDir, "vcheck");
  // An old report must never stand in for a run that failed.
  fs.rmSync(path.join(out, "report.json"), { force: true });
  const run = spawnSync("uv", ["run", "--no-project", "--with", "numpy", "--with", "opencv-python-headless", "python", "-I", tool, mp4File, out], { encoding: "utf8", maxBuffer: 1 << 26 });
  try {
    const report = JSON.parse(fs.readFileSync(path.join(out, "report.json"), "utf8"));
    const found = report.judder;
    return {
      tool: "film/review/tools/vcheck.py",
      whole_picture_repeats: found.whole_picture_repeats,
      whole_picture_repeats_at: found.whole_picture_repeats_at.slice(0, 60),
      frames_with_motion: found.frames_with_motion,
      frames_with_a_dropout: found.frames_with_a_dropout,
    };
  } catch {
    return { tool: "film/review/tools/vcheck.py", error: String(run.stderr || run.error || "no report").trim().slice(-300) };
  }
}

module.exports = { DISPLAY, BARS_DIP, ensureDisplay, launchHeaded, openPhone, allowMicrophone, calibrate, startRecording, frameTimes, frameSums, placeFrames, finalize, inspect, length, measure, judder, grabOnce, sleep };
