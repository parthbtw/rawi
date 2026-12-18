// Brings the log of a take up to date from its lossless recording, and with
// "encode" writes the delivered file again from that recording.
//
//   node refinish.cjs <motion dir> <id> [encode|check]
//
// The recording is never changed. Without "encode" the delivered file is
// left as it is and only the numbers in its log are counted again. "check"
// also runs the film's review tool on the delivered file again.
const fs = require("node:fs");
const path = require("node:path");
const screen = require("./lib/screen.cjs");
const { screen_numbers } = require("./lib/take.cjs");
const { writeJson } = require("./lib/phone.cjs");

const [DIR, ID, MODE] = process.argv.slice(2);
if (!DIR || !ID) {
  console.error("usage: node refinish.cjs <motion dir> <id> [encode]");
  process.exit(2);
}

(async () => {
  const work = path.join(DIR, "_work", ID);
  const raw = path.join(work, `${ID}.raw.mkv`);
  const mp4 = path.join(DIR, `${ID}.mp4`);
  const file = path.join(DIR, `${ID}.json`);
  const log = JSON.parse(fs.readFileSync(file, "utf8"));
  const scale = log.scale;
  let fin;
  if (MODE === "encode") {
    fin = await screen.finalize(raw, mp4, { crf: 12, size: { w: 390 * scale, h: 844 * scale } });
    log.written_again_utc = new Date().toISOString();
  } else {
    fin = screen.inspect(raw);
  }
  const measured = screen.length(mp4);
  if (measured.frames !== fin.slots) throw new Error(`${ID}.mp4 has ${measured.frames} frames, the recording fills ${fin.slots}`);
  if (Math.abs(fin.firstFrameWall - log.first_frame_wall_ms) > 1) throw new Error("the first frame's time has changed");
  const repeats = MODE === "encode" || MODE === "check" || !log.repeated_frames_in_motion || log.repeated_frames_in_motion.error ? screen.judder(mp4, work) : log.repeated_frames_in_motion;
  const out = {};
  for (const [key, value] of Object.entries(log)) {
    if (key === "measured_new_frames_per_second_best" || key === "new_frames_by_second") continue;
    if (key === "measured_new_frames_per_second") {
      Object.assign(out, screen_numbers(fin));
      continue;
    }
    if (key === "pictures_the_browser_drew" || key === "measured_how" || key === "moving_frames" || key === "moving_frames_without_a_new_picture" || key === "new_pictures_by_second") continue;
    out[key] = value;
  }
  out.frames = measured.frames;
  out.seconds = measured.seconds;
  out.placing = fin.placing;
  out.repeated_frames_in_motion = repeats;
  writeJson(file, out);
  console.log(`${ID}: ${measured.frames} frames ${measured.seconds} s, pictures ${fin.new_pictures}, while moving ${fin.moving.new_pictures_per_second} new pictures a second (${fin.moving.slots_without_a_new_picture} of ${fin.moving.slots} moving frames without one), review tool repeats ${repeats ? repeats.whole_picture_repeats : "?"} of ${repeats ? repeats.frames_with_motion : "?"}${repeats && repeats.error ? " ERROR " + repeats.error : ""}`);
})().catch((error) => {
  console.error("FAILED", error.message);
  process.exit(1);
});
