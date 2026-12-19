// Renders the frames of the Probe composition as PNG pictures.
import { bundle } from "@remotion/bundler";
import { renderFrames, selectComposition } from "@remotion/renderer";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.resolve(process.argv[2] ?? "out/probe");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const serveUrl = await bundle({ entryPoint: path.join(root, "src/index.ts"), publicDir: path.join(root, "public") });
// The bundle holds a copy of public/ (more than a gigabyte). Remove it when the script ends, or the disk fills up.
process.on("exit", () => fs.rmSync(serveUrl, { recursive: true, force: true }));
const composition = await selectComposition({ serveUrl, id: "Probe" });
await renderFrames({ composition, serveUrl, outputDir: out, inputProps: {}, imageFormat: "png", concurrency: 2, imageSequencePattern: "p[frame].[ext]", onStart: () => undefined, onFrameUpdate: () => undefined });
console.log("done");
