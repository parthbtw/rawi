// Makes lib/study/captions.json and runs its one batch of English lines.
//
//   node --no-warnings lib/study/tools/captions.mjs build \
//       --transcripts openai-gpt-transcribe=<transcripts.jsonl> \
//       --transcripts cohere-transcribe-2=<transcripts.jsonl> \
//       --transcripts ft--parthbtw--rawi-emirati-asr--13b28de7bbe8=<transcripts.jsonl>
//   node --no-warnings lib/study/tools/captions.mjs batch
//   node --no-warnings lib/study/tools/captions.mjs translate --base https://rawi-captions.vercel.app --approved
//
// Run from apps/web. The transcripts files are the saved bake-off and final
// scoring runs, MyDrive/rawi/bakeoff/mixat_test/<key>/transcripts.jsonl.
// "translate" spends money (well under one US cent): it runs only with
// --approved, which stands for Parth's yes to the batch in batch.json.

import { readFileSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { batchRequests, missingEnglish, tidyArabic, tidyEnglish } from "../captions.ts";

const CAPTIONS = "lib/study/captions.json";
const BATCH = "lib/study/batch.json";
const DRAW = "lib/study/draw.json";
const SEED = "lib/translate/seed.json";
const SPLIT_SIZE = 1585;

const RUNS = {
  "openai-gpt-transcribe": { modelId: "gpt-transcribe", revision: null, run: "Bake-off run of 10 and 11 December 2026" },
  "cohere-transcribe-2": { modelId: "CohereLabs/cohere-transcribe-2.0", revision: null, run: "Bake-off run of 10 and 11 December 2026" },
  "ft--parthbtw--rawi-emirati-asr--13b28de7bbe8": {
    modelId: "parthbtw/rawi-emirati-asr",
    revision: "13b28de7bbe81c08aad6e7defa603227b963b16f",
    run: "Final test scoring of 13 December 2026",
  },
};

// The practice clip shows the clip page's saved captions of heritage-2.
const PRACTICE_LINES = [
  "العريس لبس البشت يوم عرسه.",
  "الصالونة مع العيش غدانا اليوم.",
  "الكنعد من أغلى الأسماك في السوق.",
];

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function writeJson(path, value) {
  writeFileSync(path, `${JSON.stringify(value, null, 1)}\n`, "utf8");
}

function option(args, name) {
  const values = [];
  args.forEach((arg, index) => {
    if (arg === name && args[index + 1]) values.push(args[index + 1]);
  });
  return values;
}

function studyClips() {
  const draw = readJson(DRAW);
  return [...draw.chosen, ...draw.reserves];
}

function readTranscripts(key, path) {
  const run = RUNS[key];
  if (!run) throw new Error(`Unknown model key ${key}.`);
  const records = readFileSync(path, "utf8")
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
  if (records.length !== SPLIT_SIZE) throw new Error(`${path} has ${records.length} lines, not ${SPLIT_SIZE}.`);
  const byClip = new Map();
  for (const record of records) {
    if (record.model_id !== run.modelId) throw new Error(`${path} holds ${record.model_id}, not ${run.modelId}.`);
    if ((record.revision ?? null) !== run.revision) throw new Error(`${path} holds revision ${record.revision}.`);
    byClip.set(record.clip_id, record);
  }
  return byClip;
}

function build(args) {
  const pairs = option(args, "--transcripts").map((pair) => pair.split("="));
  if (pairs.length === 0) throw new Error("Name at least one --transcripts key=path.");
  const clips = {};
  for (const clip of studyClips()) clips[clip] = {};
  const sources = {};
  for (const [key, path] of pairs) {
    const byClip = readTranscripts(key, path);
    sources[key] = { ...RUNS[key], file: `MyDrive/rawi/bakeoff/mixat_test/${key}/transcripts.jsonl` };
    for (const clip of Object.keys(clips)) {
      // The bake-off names a clip mixat_test-NNNNN; the app names it mixat-test-NNNNN.
      const record = byClip.get(clip.replace("mixat-test-", "mixat_test-"));
      if (!record || record.error) throw new Error(`${key} has no transcript of ${clip}.`);
      clips[clip][key] = { arabic: tidyArabic(record.hypothesis), english: null };
    }
  }
  const seed = readJson(SEED);
  const practiceEnglish = PRACTICE_LINES.map((line) => {
    if (!seed[line]) throw new Error(`The saved captions have no English line for ${line}.`);
    return seed[line];
  });
  writeJson(CAPTIONS, {
    about:
      "Captions of the listener study clips: each model's saved transcript of the whole clip and its English line from one batch of the app's translation route. Made by lib/study/tools/captions.mjs.",
    sources,
    clips,
    translation: null,
    practice: {
      clip: "heritage-2",
      arabic: PRACTICE_LINES.join(" "),
      english: practiceEnglish.join(" "),
      source: "The saved captions of the clip page",
    },
  });
  console.log(`Wrote ${CAPTIONS}: ${Object.keys(clips).length} clips, ${pairs.length} models.`);
}

function batch() {
  const captions = readJson(CAPTIONS);
  const models = Object.keys(captions.sources);
  const requests = batchRequests(captions, models);
  const characters = requests.reduce((sum, r) => sum + r.body.lines[0].text.length, 0);
  writeJson(BATCH, {
    about:
      "The one batch of English lines for the listener study. Each request is one clip and one model, sent to POST /api/translate, the route that translates every caption line of the app.",
    requests: requests.length,
    arabicCharacters: characters,
    list: requests,
  });
  console.log(`Wrote ${BATCH}: ${requests.length} requests, ${characters} Arabic characters.`);
}

async function translate(args) {
  if (!args.includes("--approved")) {
    throw new Error("The batch costs money. Run it only after Parth's yes, with --approved.");
  }
  const [base] = option(args, "--base");
  if (!base) throw new Error("Name the address with --base, such as https://rawi-captions.vercel.app.");
  const pause = Number(option(args, "--pause-seconds")[0] ?? "21") * 1000;
  const captions = readJson(CAPTIONS);
  const models = Object.keys(captions.sources);
  const todo = batchRequests(captions, models).filter((r) => captions.clips[r.clip][r.model].english === null);
  let routeModel = captions.translation?.model ?? null;
  let sent = 0;
  for (const request of todo) {
    for (let attempt = 1; ; attempt += 1) {
      const response = await fetch(`${base.replace(/\/+$/, "")}/api/translate`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: base.replace(/\/+$/, "") },
        body: JSON.stringify(request.body),
      });
      if (response.status === 429 && attempt < 4) {
        const wait = Number(response.headers.get("retry-after") ?? "60");
        console.log(`Rate limited; waiting ${wait} s.`);
        await sleep(wait * 1000);
        continue;
      }
      if (!response.ok) throw new Error(`${request.clip} ${request.model}: status ${response.status}.`);
      const body = await response.json();
      const line = body.lines?.find((l) => l.id === 0);
      if (!line || !line.text_en) throw new Error(`${request.clip} ${request.model}: no English line.`);
      if (routeModel && body.model !== routeModel) throw new Error(`The route changed model to ${body.model}.`);
      routeModel = body.model;
      captions.clips[request.clip][request.model].english = tidyEnglish(line.text_en);
      writeJson(CAPTIONS, captions);
      break;
    }
    sent += 1;
    console.log(`${sent} of ${todo.length}: ${request.clip} ${request.model}`);
    if (sent < todo.length) await sleep(pause);
  }
  const missing = missingEnglish(captions, models);
  if (missing.length > 0) throw new Error(`Still missing: ${missing.join(", ")}`);
  captions.translation = {
    route: `POST ${base.replace(/\/+$/, "")}/api/translate`,
    model: routeModel,
    translatedAt: new Date().toISOString(),
    requests: batchRequests(captions, models).length,
  };
  writeJson(CAPTIONS, captions);
  console.log(`Done: every clip has its English lines, translated by ${routeModel}.`);
}

const [command, ...args] = process.argv.slice(2);
const commands = { build, batch, translate };
if (!commands[command]) {
  console.error("Use one of: build, batch, translate.");
  process.exit(2);
}
try {
  await commands[command](args);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
