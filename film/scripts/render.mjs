// Renders a stretch of the film to an H.264 file.
//
//   node scripts/render.mjs --from 18 --to 38 --out out/test.mp4 [--sub 6] [--scale 1] [--crf 14] [--keep]
//
// Times are seconds of the film. With --sub N every frame is rendered N times
// across a 180 degree shutter and the pictures are mixed into one: real
// motion blur. Each stretch is first written as JPEG pictures, then joined
// by ffmpeg, so stretches rendered at different times join without a seam.
import { bundle } from "@remotion/bundler";
import { renderFrames, selectComposition } from "@remotion/renderer";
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

const from = Number(arg("from", "0"));
const to = Number(arg("to", "240"));
const sub = Number(arg("sub", "1"));
const scale = Number(arg("scale", "1"));
const crf = arg("crf", "14");
const out = path.resolve(arg("out", "out/film.mp4"));
const concurrency = Number(arg("concurrency", String(Math.max(1, os.cpus().length))));
const FPS = 60;

const id = sub === 1 ? "Film" : `FilmSub${sub}`;
const first = Math.round(from * FPS) * sub;
const last = Math.round(to * FPS) * sub - 1;
const dir = `${out}.frames`;
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });

const started = Date.now();
const serveUrl = arg("bundle") ?? (await bundle({ entryPoint: path.join(root, "src/index.ts"), publicDir: path.join(root, "public") }));
// A bundle made here holds a copy of public/ (more than a gigabyte). Remove it when the script ends.
if (!arg("bundle")) process.on("exit", () => fs.rmSync(serveUrl, { recursive: true, force: true }));
const composition = await selectComposition({ serveUrl, id });
let done = 0;
await renderFrames({
  composition,
  serveUrl,
  outputDir: dir,
  inputProps: {},
  frameRange: [first, last],
  imageFormat: "jpeg",
  jpegQuality: 96,
  scale,
  concurrency,
  imageSequencePattern: "f[frame].[ext]",
  onStart: () => undefined,
  onFrameUpdate: (n) => {
    done = n;
    if (n % (120 * sub) === 0) {
      const secs = (Date.now() - started) / 1000;
      console.log(`  ${n} of ${last - first + 1} pictures, ${(n / secs).toFixed(1)} a second`);
    }
  },
});
const renderSecs = (Date.now() - started) / 1000;

// Remotion numbers the pictures by frame with zero padding; find the pattern.
const files = fs.readdirSync(dir).filter((f) => f.endsWith(".jpeg")).sort();
const digits = files[0].replace(/^f/, "").replace(/\.jpeg$/, "").length;
const filters = [];
if (sub > 1) filters.push(`tmix=frames=${sub}`, `select='not(mod(n+1\\,${sub}))'`, "setpts=N/(60*TB)");
if (scale !== 1) filters.push("scale=1920:1080:flags=area");
filters.push("scale=in_range=full:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709", "format=yuv420p");
execFileSync(
  "ffmpeg",
  [
    "-hide_banner", "-loglevel", "error", "-y",
    "-framerate", String(FPS * sub), "-start_number", String(first), "-i", path.join(dir, `f%0${digits}d.jpeg`),
    "-vf", filters.join(","),
    "-r", String(FPS), "-c:v", "libx264", "-preset", "slow", "-crf", String(crf), "-g", "60", "-bf", "2",
    "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
    "-movflags", "+faststart", out,
  ],
  { stdio: "inherit" },
);
if (!flag("keep")) fs.rmSync(dir, { recursive: true, force: true });
console.log(`wrote ${out}: ${to - from} s, ${last - first + 1} pictures in ${renderSecs.toFixed(0)} s (${((last - first + 1) / renderSecs).toFixed(1)} a second), sub ${sub}, scale ${scale}`);
