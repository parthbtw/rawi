// Sample content for the gallery page only. Nothing here is shown in the app.

/**
 * A QR code for https://rawi-captions.vercel.app (version 3, level M), as
 * rows of modules, 1 for dark. Made once with the segno library for this
 * page; screens make their own codes with makeQrCode() in lib/voicecard.
 */
const QR_ROWS = [
  "11111110000100100001001111111",
  "10000010010110001010001000001",
  "10111010000010110111101011101",
  "10111010000111001010001011101",
  "10111010001010000010101011101",
  "10000010111110011011001000001",
  "11111110101010101010101111111",
  "00000000011101011111000000000",
  "10010110110100101000110100000",
  "01000001100011011110111101001",
  "11110011101011110111111111110",
  "01010000100011001000000010110",
  "00001110101110111101111001011",
  "01101101100101111101110000000",
  "11111011110001101010101001111",
  "01111100000000010110101001010",
  "10101010100011000100110100010",
  "00101101110111110000011101001",
  "10001110101000101000001110011",
  "00011001110000111110001100011",
  "10111110100110000001111110100",
  "00000000111110101001100010111",
  "11111110000110000000101010010",
  "10000010111110110000100011110",
  "10111010010010000110111110001",
  "10111010101001000000001111110",
  "10111010010010100001010011101",
  "10000010010010110100110110010",
  "11111110100011000100100010010",
];

export const SAMPLE_QR = {
  size: QR_ROWS.length,
  modules: QR_ROWS.map((row) => [...row].map((cell) => cell === "1")),
};

/**
 * Caption lines from Rawi's synthetic heritage training sentences
 * (ml/heritage/train_manifest.jsonl, ids hr-002 and hr-079): written for the
 * project and voiced by text to speech, not said by a real person. The
 * English lines were written for this page.
 */
export const SAMPLE_LINES = [
  {
    id: "hr-002",
    text: "لجنة المزاينة تشوف شكل الراس وطول الرقبة.",
    english: "The mazayna judges look at the shape of the head and the length of the neck.",
  },
  {
    id: "hr-079",
    text: "قدموا لنا تمر الخلاص ويا القهوة.",
    english: "They served us Khalas dates with the coffee.",
  },
] as const;
