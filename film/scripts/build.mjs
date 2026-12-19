// Renders the film in stretches and joins them.
//
//   node scripts/build.mjs --plan plans/film.json --out out/film.mp4 [--crf 17] [--preset slow]
//                          [--fresh 26,36] [--force] [--audio out/mix.wav] [--scale 1]
//
// The plan lists stretches of the film: {"from": 26, "to": 28, "sub": 6}.
// Times are seconds. "sub" is how many pictures are rendered for every frame:
// 1 for calm stretches, 4 or 6 where something moves fast, so that the extra
// pictures can be mixed into real motion blur (a 180 degree shutter).
//
// Every stretch is kept as its own H.264 file in out/segments. A stretch that
// is already there is not rendered again, unless --force is given or
// --fresh a,b names a time range that has changed. The stretches are joined
// without encoding them a second time.
import { bundle } from "@remotion/bundler";
import { openBrowser, renderFrames, selectComposition } from "@remotion/renderer";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const flag = (name) => process.argv.includes(`--${name}`);

const FPS = 60;
const plan = JSON.parse(fs.readFileSync(path.resolve(arg("plan", "plans/film.json")), "utf8"));
const out = path.resolve(arg("out", "out/film.mp4"));
const crf = arg("crf", "17");
const preset = arg("preset", "slow");
const scale = Number(arg("scale", "1"));
const audio = arg("audio");
const concurrency = Number(arg("concurrency", String(Math.max(1, os.cpus().length))));
const fresh = (arg("fresh", "") || "")
  .split(";")
  .filter(Boolean)
  .map((r) => r.split(",").map(Number));
const segDir = path.resolve(arg("segments", "out/segments"));
fs.mkdirSync(segDir, { recursive: true });

const frames = (s) => Math.round(s * FPS);
const segments = plan.segments.map((s) => ({ ...s, sub: s.sub ?? 1 }));
for (let i = 1; i < segments.length; i++) {
  if (frames(segments[i].from) !== frames(segments[i - 1].to)) {
    throw new Error(`The plan has a gap or an overlap at ${segments[i].from} s.`);
  }
}

const name = (s) => `seg-${frames(s.from)}-${frames(s.to)}-s${s.sub}-x${scale}-q${crf}.mp4`;
const stale = (s) => flag("force") || fresh.some(([a, b]) => s.from < b && s.to > a);
const todo = segments.filter((s) => stale(s) || !fs.existsSync(path.join(segDir, name(s))));

const started = Date.now();
if (todo.length > 0) {
  const serveUrl = await bundle({ entryPoint: path.join(root, "src/index.ts"), publicDir: path.join(root, "public") });
  // The bundle holds a copy of public/ (more than a gigabyte). Remove it when the script ends, or the disk fills up.
  process.on("exit", () => fs.rmSync(serveUrl, { recursive: true, force: true }));
  const browser = await openBrowser("chrome");
  const compositions = {};
  for (const s of todo) {
    const id = s.sub === 1 ? "Film" : `FilmSub${s.sub}`;
    compositions[id] ??= await selectComposition({ serveUrl, id, puppeteerInstance: browser });
    const first = frames(s.from) * s.sub;
    const last = frames(s.to) * s.sub - 1;
    const file = path.join(segDir, name(s));
    const dir = `${file}.frames`;
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const t0 = Date.now();
    await renderFrames({
      composition: compositions[id],
      serveUrl,
      puppeteerInstance: browser,
      outputDir: dir,
      inputProps: {},
      frameRange: [first, last],
      imageFormat: "jpeg",
      jpegQuality: 96,
      scale,
      concurrency,
      imageSequencePattern: "f[frame].[ext]",
      onStart: () => undefined,
      onFrameUpdate: () => undefined,
    });
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".jpeg")).sort();
    const digits = files[0].replace(/^f/, "").replace(/\.jpeg$/, "").length;
    const filters = [];
    if (s.sub > 1) filters.push(`tmix=frames=${s.sub}`, `select='not(mod(n+1\\,${s.sub}))'`, `setpts=N/(${FPS}*TB)`);
    if (scale !== 1) filters.push("scale=1920:1080:flags=lanczos");
    filters.push("scale=in_range=full:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709", "format=yuv420p");
    const tmp = `${file}.part.mp4`;
    execFileSync(
      "ffmpeg",
      [
        "-hide_banner", "-loglevel", "error", "-y",
        "-framerate", String(FPS * s.sub), "-start_number", String(first), "-i", path.join(dir, `f%0${digits}d.jpeg`),
        "-vf", filters.join(","),
        "-r", String(FPS), "-c:v", "libx264", "-preset", preset, "-crf", String(crf), "-g", "60", "-bf", "2",
        "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
        "-video_track_timescale", "15360", tmp,
      ],
      { stdio: "inherit" },
    );
    fs.renameSync(tmp, file);
    fs.rmSync(dir, { recursive: true, force: true });
    const secs = (Date.now() - t0) / 1000;
    console.log(`  ${s.from} to ${s.to} s, sub ${s.sub}: ${last - first + 1} pictures in ${secs.toFixed(0)} s (${((last - first + 1) / secs).toFixed(1)} a second)`);
  }
  await browser.close({ silent: true });
}

// Join the stretches without encoding them again, and add the sound if there is one.
const list = `${out}.txt`;
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(list, segments.map((s) => `file '${path.join(segDir, name(s))}'`).join("\n") + "\n");
const join = ["-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", list];
if (audio) join.push("-i", path.resolve(audio), "-map", "0:v:0", "-map", "1:a:0", "-c:a", "aac", "-b:a", "320k", "-ar", "48000", "-ac", "2", "-shortest");
join.push("-c:v", "copy", "-movflags", "+faststart", out);
execFileSync("ffmpeg", join, { stdio: "inherit" });
fs.rmSync(list);
const total = segments[segments.length - 1].to - segments[0].from;
console.log(`wrote ${out}: ${total} s, ${todo.length} of ${segments.length} stretches rendered, ${((Date.now() - started) / 1000).toFixed(0)} s`);
