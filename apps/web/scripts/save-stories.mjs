#!/usr/bin/env node
// Saves fresh captions for the built-in stories in lib/stories/saved.json.
//
// It asks the speech service once for /health and once per story for
// /transcribe, so it WAKES THE LIVE SPEECH MODEL and costs money. Run it
// only with Parth's yes. It never calls OpenAI: each caption's English line
// comes from lib/translate/seed.json, and a line without one is reported.
//
// Usage, from apps/web (Node 22.18 or newer):
//
//   RAWI_ASR_URL=<speech service address> \
//   NEXT_PUBLIC_SAMPLES_BASE_URL=<public samples folder> \
//   node scripts/save-stories.mjs            # looks only, writes nothing
//   node scripts/save-stories.mjs --write    # writes saved.json
//
// Options: --only heritage-2,mixat-test-00564   some stories only
//          --day 2026-12-14                     the day to record
//          --allow-missing-english              save lines with no English
//          --wait 360                           seconds to wait for a wake
//
// To use answers the live service gave earlier instead of calling it, pass
// the folder that holds one unchanged answer per story (<story id>.json),
// the model revision /health reported then, and that day. This wakes
// nothing:
//
//   node scripts/save-stories.mjs --from <folder> --revision <commit> \
//     --day 2026-12-13 --write
//
// In the cloud sandbox, Node needs NODE_USE_ENV_PROXY=1 and
// NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt to go through its proxy.

import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

if (!process.features.typescript) {
  console.error("This script needs Node 22.18 or newer, which can load TypeScript files.");
  process.exit(2);
}

// Node warns that apps/web/package.json names no module type when it loads
// the TypeScript file below. That is expected here, so only that warning is
// left out; every other warning still prints.
process.removeAllListeners("warning");
process.on("warning", (warning) => {
  if (warning.code !== "MODULE_TYPELESS_PACKAGE_JSON") console.warn(`${warning.name}: ${warning.message}`);
});

const { answerProblem, refreshStory } = await import("../lib/stories/refresh.ts");

const SAVED = fileURLToPath(new URL("../lib/stories/saved.json", import.meta.url));
const SEED = fileURLToPath(new URL("../lib/translate/seed.json", import.meta.url));

const { values } = parseArgs({
  options: {
    asr: { type: "string" },
    samples: { type: "string" },
    from: { type: "string" },
    revision: { type: "string" },
    only: { type: "string" },
    day: { type: "string" },
    wait: { type: "string", default: "360" },
    write: { type: "boolean", default: false },
    "allow-missing-english": { type: "boolean", default: false },
  },
});

const asr = (values.asr ?? process.env.RAWI_ASR_URL ?? "").trim().replace(/\/+$/, "");
const samples = (values.samples ?? process.env.NEXT_PUBLIC_SAMPLES_BASE_URL ?? "").trim().replace(/\/+$/, "");
const fromDir = values.from ? resolve(values.from) : null;
if (!fromDir && (!asr || !samples)) {
  console.error("Set RAWI_ASR_URL and NEXT_PUBLIC_SAMPLES_BASE_URL, or pass --asr and --samples, or --from.");
  process.exit(2);
}
if (values.revision !== undefined && !/^[0-9a-f]{40}$/.test(values.revision)) {
  console.error("--revision must be the model repo's full 40 letter commit id.");
  process.exit(2);
}
const day = values.day ?? new Date().toISOString().slice(0, 10);
if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) {
  console.error(`--day must look like 2026-12-14, not ${day}.`);
  process.exit(2);
}
const waitMs = Number(values.wait) * 1000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits for /health to answer 200, through a cold start. */
async function health() {
  const deadline = Date.now() + waitMs;
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(`${asr}/health`, { signal: AbortSignal.timeout(170_000) });
      if (response.ok) return await response.json();
      if (response.status === 503) throw new Error("the speech service says its model could not be loaded (503)");
      console.log(`  /health answered ${response.status}, try ${attempt}`);
    } catch (error) {
      if (String(error).includes("503")) throw error;
      console.log(`  /health gave no answer yet (${error.name ?? error}), try ${attempt}`);
    }
    if (Date.now() > deadline) throw new Error(`no answer from /health within ${values.wait} seconds`);
    await sleep(10_000);
  }
}

async function transcribe(id) {
  const audio = await fetch(`${samples}/${id}.wav`);
  if (!audio.ok) throw new Error(`the audio for ${id} answered ${audio.status}`);
  const form = new FormData();
  form.append("audio", new Blob([await audio.arrayBuffer()], { type: "audio/wav" }), `${id}.wav`);
  const response = await fetch(`${asr}/transcribe`, { method: "POST", body: form, signal: AbortSignal.timeout(300_000) });
  if (!response.ok) throw new Error(`/transcribe answered ${response.status} for ${id}: ${(await response.text()).slice(0, 200)}`);
  return response.json();
}

const saved = JSON.parse(await readFile(SAVED, "utf8"));
const english = JSON.parse(await readFile(SEED, "utf8"));
const only = values.only ? new Set(values.only.split(",").map((id) => id.trim())) : null;
const targets = saved.stories.filter((story) => !only || only.has(story.id));
if (targets.length === 0) {
  console.error("No story matches --only.");
  process.exit(2);
}

process.on("uncaughtException", (error) => {
  console.error(`Stopped: ${error.message}`);
  process.exit(1);
});

const savedAnswer = async (id) => JSON.parse(await readFile(join(fromDir, `${id}.json`), "utf8"));

let service;
if (fromDir) {
  // The answers name their model; the revision is the one /health gave then.
  service = { model_id: (await savedAnswer(targets[0].id)).model_id, model_revision: values.revision ?? null };
  console.log(`Reading saved answers from ${fromDir}`);
} else {
  console.log("Waking the speech service...");
  service = await health();
}
console.log(`Model: ${service.model_id} (revision ${service.model_revision ?? "none"})`);

const fresh = new Map();
let missing = 0;
for (const old of targets) {
  const answer = fromDir ? await savedAnswer(old.id) : await transcribe(old.id);
  const problem = answerProblem(answer, service);
  if (problem) throw new Error(`${old.id}: ${problem}`);
  const { story, missingEnglish } = refreshStory(old.id, answer, service, english, day);
  const sameText = JSON.stringify(story.segments.map((s) => s.text)) === JSON.stringify(old.segments.map((s) => s.text));
  console.log(
    `${old.id}: ${story.segments.length} lines, ${sameText ? "same words as before" : "new words"}, ` +
      `${missingEnglish.length} without English`,
  );
  for (const text of missingEnglish) console.log(`  no English yet: ${text}`);
  missing += missingEnglish.length;
  fresh.set(old.id, story);
}

if (missing > 0 && !values["allow-missing-english"]) {
  console.error(`${missing} lines have no stored English. Nothing was written.`);
  process.exit(1);
}
if (!values.write) {
  console.log("Looked only. Run again with --write to save.");
  process.exit(0);
}
const stories = saved.stories.map((story) => fresh.get(story.id) ?? story);
await writeFile(SAVED, `${JSON.stringify({ ...saved, stories }, null, 2)}\n`);
console.log(`Saved ${fresh.size} stories to lib/stories/saved.json.`);
