// The eleven scenes on the beat grid: 120 beats a minute, a bar is 2 s, the
// film is 120 bars. Every scene starts on the first beat of a bar.
import { bar } from "./kit/core";

export const scenes = {
  s1: { start: bar(1), end: bar(5) }, //   0:00 to 0:08  silence, then a voice
  s2: { start: bar(5), end: bar(14) }, //  0:08 to 0:26  the problem
  s3: { start: bar(14), end: bar(19) }, // 0:26 to 0:36  the reveal
  s4: { start: bar(19), end: bar(39) }, // 0:36 to 1:16  Listen
  s5: { start: bar(39), end: bar(50) }, // 1:16 to 1:38  heritage words
  s6: { start: bar(50), end: bar(66) }, // 1:38 to 2:10  the stall story
  s7: { start: bar(66), end: bar(81) }, // 2:10 to 2:40  the Majlis
  s8: { start: bar(81), end: bar(89) }, // 2:40 to 2:56  everything else, and Arabic
  s9: { start: bar(89), end: bar(103) }, // 2:56 to 3:24 the proof
  s10: { start: bar(103), end: bar(112) }, // 3:24 to 3:42 what it means
  s11: { start: bar(112), end: bar(121) }, // 3:42 to 4:00 the end
} as const;

export type SceneId = keyof typeof scenes;
