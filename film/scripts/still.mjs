// Renders still pictures of a composition.
//   node scripts/still.mjs <composition> <out.png> [frame] [scale]
//   node scripts/still.mjs --many <composition> <outDir> <frame,frame,...> [scale]
import { bundle } from "@remotion/bundler";
import { renderStill, selectComposition } from "@remotion/renderer";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const many = args[0] === "--many";
if (many) args.shift();
const [id, out, frameArg = "0", scaleArg = "1"] = args;
if (!id || !out) {
  console.error("usage: node scripts/still.mjs [--many] <composition> <out> [frame(s)] [scale]");
  process.exit(1);
}

const serveUrl = await bundle({ entryPoint: path.join(root, "src/index.ts"), publicDir: path.join(root, "public") });
// The bundle holds a copy of public/ (more than a gigabyte). Remove it when the script ends, or the disk fills up.
process.on("exit", () => fs.rmSync(serveUrl, { recursive: true, force: true }));
const composition = await selectComposition({ serveUrl, id });
const frames = many ? frameArg.split(",").map(Number) : [Number(frameArg)];
if (many) fs.mkdirSync(out, { recursive: true });
for (const frame of frames) {
  const output = many ? path.join(out, `f${String(frame).padStart(5, "0")}.png`) : out;
  await renderStill({ composition, serveUrl, output, frame, scale: Number(scaleArg), imageFormat: "png" });
  console.log("wrote", output);
}
