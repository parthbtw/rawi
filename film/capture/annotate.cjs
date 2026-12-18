// Adds the written notes about takes (which one is best, what a viewer
// could doubt, how times relate to pictures) to the takes' own logs.
//
//   node annotate.cjs <motion dir> [notes file]
//
// The notes file maps a take's id, or "*" for every take that has a
// microphone record, to the fields that are written into its log.
const fs = require("node:fs");
const path = require("node:path");
const { writeJson } = require("./lib/phone.cjs");

const [DIR, NOTES = path.join(__dirname, "take-notes.json")] = process.argv.slice(2);
if (!DIR) {
  console.error("usage: node annotate.cjs <motion dir> [notes file]");
  process.exit(2);
}
const notes = JSON.parse(fs.readFileSync(NOTES, "utf8"));
for (const name of fs.readdirSync(DIR).filter((f) => f.endsWith(".json")).sort()) {
  const file = path.join(DIR, name);
  const log = JSON.parse(fs.readFileSync(file, "utf8"));
  if (log.kind !== "motion") continue;
  let changed = false;
  const mic = log.microphone;
  if (mic && typeof mic.file_starts_t === "number" && mic.fed_file_layout && notes["*"]) {
    // When the page first reported speech, against the first clip's start.
    const hears = log.events.find((e) => e.type === "status" && e.attribute === "data-activity" && e.value === "hearing");
    const first = mic.fed_file_layout.clips[0];
    if (hears && first) {
      mic.page_first_hears_speech_t = hears.t;
      mic.first_clip_starts_t = Math.round((mic.file_starts_t + first.from_s) * 1000) / 1000;
      mic.file_starts_cross_check = `The page first reports speech at ${hears.t} s, ${Math.round((hears.t - mic.file_starts_t - first.from_s) * 1000)} ms after the first sample of the first clip at ${mic.first_clip_starts_t} s. The page cannot report speech before the clip starts, so the file cannot have started later than ${Math.round((hears.t - first.from_s) * 1000) / 1000} s.`;
    }
    Object.assign(log, notes["*"]);
    changed = true;
  }
  if (notes[log.id]) {
    Object.assign(log, notes[log.id]);
    changed = true;
  }
  if (changed) {
    writeJson(file, log);
    console.log("noted", log.id);
  }
}
