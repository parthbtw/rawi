// Gathers every capture's own record into one manifest.json.
//   node build-manifest.cjs <captures dir>
const fs = require("node:fs");
const path = require("node:path");
const root = process.argv[2];
const entries = [];
const stillsDir = path.join(root, "stills");
for (const lang of fs.existsSync(stillsDir) ? fs.readdirSync(stillsDir).sort() : []) {
  for (const name of fs.readdirSync(path.join(stillsDir, lang)).filter((f) => /^stills.*\.json$/.test(f)).sort()) {
    const data = JSON.parse(fs.readFileSync(path.join(stillsDir, lang, name), "utf8"));
    for (const entry of data.entries) {
      if (!fs.existsSync(path.join(root, entry.file))) continue;
      entries.push({ ...entry, pixels: "1170 x 2532", browser: `Chromium ${data.browser}` });
    }
  }
}
// A picture taken again replaces the older one of the same name.
const newest = new Map();
for (const entry of entries) {
  const before = newest.get(entry.id);
  if (!before || String(entry.taken_utc) > String(before.taken_utc)) newest.set(entry.id, entry);
}
entries.length = 0;
entries.push(...[...newest.values()].sort((a, b) => (a.language + a.taken_utc < b.language + b.taken_utc ? -1 : 1)));
const motionDir = path.join(root, "motion");
for (const name of fs.existsSync(motionDir) ? fs.readdirSync(motionDir).filter((f) => f.endsWith(".json")).sort() : []) {
  const data = JSON.parse(fs.readFileSync(path.join(motionDir, name), "utf8"));
  if (!data.file || data.kind !== "motion") continue; // a session or wake log
  if (!fs.existsSync(path.join(motionDir, data.file))) continue;
  if (/^(rehearsal-|x-)/.test(data.id)) continue;
  const { network, console: consoleLog, blocked, new_frames_by_second, new_pictures_by_second, first_frame_wall_ms, events_before_first_frame, ...entry } = data;
  entries.push({ ...entry, file: `motion/${data.file}`, full_log: `motion/${name}` });
}
const notesFile = path.join(root, "notes.json");
const notes = fs.existsSync(notesFile) ? JSON.parse(fs.readFileSync(notesFile, "utf8")) : {};
const manifest = {
  about: "Captures of the live Rawi app for the launch film. Every file is the phone layout (390 by 844 CSS pixels, touch on, safe areas of 47 px at the top and 34 px at the bottom). Nothing inside a screen was changed, restyled or made up. Times in events are seconds from a file's first frame.",
  site: "https://rawi-captions.vercel.app",
  made_utc: new Date().toISOString(),
  ...notes,
  counts: { stills: entries.filter((e) => e.kind === "still").length, motion: entries.filter((e) => e.kind === "motion").length },
  entries,
};
fs.writeFileSync(path.join(root, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(JSON.stringify(manifest.counts));
