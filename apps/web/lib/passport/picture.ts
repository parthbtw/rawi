import { MARK_SHAPES, markHeight, markPaths } from "@/design/mark";
import { color } from "@/design/tokens";

// The picture a visitor shares at the end: their words, the Rawi mark and
// the link, drawn on a canvas in the app's look. Home's black top with the
// count, then a white sheet with the words.

export const PICTURE_WIDTH = 1080;
export const PICTURE_HEIGHT = 1350;
/** The most words the picture shows; the rest are counted under them. */
export const PICTURE_WORDS = 8;
/** The address printed on the picture. */
export const PICTURE_LINK = "rawi-captions.vercel.app";

const MARGIN = 72;
const TOP_HEIGHT = 540;
const SHEET_RADIUS = 40;
const GRID_TOP = 584;
const ROW_HEIGHT = 144;
const COLUMN_GAP = 36;
const COLUMN_WIDTH = (PICTURE_WIDTH - 2 * MARGIN - COLUMN_GAP) / 2;

export type PictureWord = { term: string; transliteration: string };

export type PictureText = {
  /** "ltr" for English, "rtl" for Arabic: the layout mirrors. */
  dir: "ltr" | "rtl";
  title: string;
  /** The count as digits, for example "12". */
  count: string;
  /** The line under the count, for example "12 heritage words from Al Dhafra". */
  countLine: string;
  /** For example "and 4 more", or null when every word fits. */
  more: string | null;
  words: PictureWord[];
  link: string;
  /** CSS font family list. Leave out to use the page's own. */
  fontFamily?: string;
};

/** The words that fit on the picture and how many are left over. */
export function pictureWords<T>(words: readonly T[], max = PICTURE_WORDS): { shown: T[]; more: number } {
  return { shown: words.slice(0, max), more: Math.max(0, words.length - max) };
}

/**
 * Where a word's cell starts: two columns, filled along the reading
 * direction, so an Arabic picture starts on the right. x is the cell's
 * leading edge, y the top of the cell.
 */
export function cellOrigin(index: number, dir: "ltr" | "rtl"): { x: number; y: number } {
  const column = index % 2;
  const row = Math.floor(index / 2);
  const left = MARGIN + column * (COLUMN_WIDTH + COLUMN_GAP);
  const x = dir === "ltr" ? left : PICTURE_WIDTH - left;
  return { x, y: GRID_TOP + row * ROW_HEIGHT };
}

/** A small repeatable noise tile, the app's film grain. */
function grainTile(size = 160, seed = 7): HTMLCanvasElement {
  const tile = document.createElement("canvas");
  tile.width = size;
  tile.height = size;
  const context = tile.getContext("2d");
  if (!context) return tile;
  const image = context.createImageData(size, size);
  let state = seed;
  for (let i = 0; i < image.data.length; i += 4) {
    // A small linear congruential generator, so every picture gets the
    // same grain.
    state = (state * 1664525 + 1013904223) >>> 0;
    const value = state >>> 24;
    image.data[i] = value;
    image.data[i + 1] = value;
    image.data[i + 2] = value;
    image.data[i + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  return tile;
}

function font(weight: number, size: number, family: string): string {
  return `${weight} ${size}px ${family}`;
}

/** Shrinks the font until the text fits the width, down to `min`. */
function fitFont(
  context: CanvasRenderingContext2D,
  text: string,
  weight: number,
  size: number,
  min: number,
  family: string,
  width: number,
): number {
  let current = size;
  context.font = font(weight, current, family);
  while (current > min && context.measureText(text).width > width) {
    current -= 2;
    context.font = font(weight, current, family);
  }
  return current;
}

function drawMark(context: CanvasRenderingContext2D, x: number, y: number, width: number, fill: string) {
  const shape = MARK_SHAPES.full;
  const stroke = width / shape.width;
  const [top, bottom] = markPaths(shape);
  context.save();
  context.translate(x, y + (markHeight(shape) * stroke) / 2);
  context.scale(stroke, stroke);
  context.strokeStyle = fill;
  context.lineWidth = 1;
  context.lineCap = "butt";
  context.lineJoin = "miter";
  context.miterLimit = 8;
  context.stroke(new Path2D(top));
  context.stroke(new Path2D(bottom));
  context.restore();
}

/** Draws the picture on a canvas of PICTURE_WIDTH by PICTURE_HEIGHT. */
export function drawPicture(context: CanvasRenderingContext2D, text: PictureText): void {
  const rtl = text.dir === "rtl";
  const start = rtl ? PICTURE_WIDTH - MARGIN : MARGIN;
  const align: CanvasTextAlign = rtl ? "right" : "left";
  const family = text.fontFamily ?? "sans-serif";

  // The black top deepening to blue, as on Home.
  const top = context.createLinearGradient(0, 0, 0, TOP_HEIGHT);
  top.addColorStop(0, color.black.value);
  top.addColorStop(0.45, color.navy.value);
  top.addColorStop(0.82, color.blue800.value);
  top.addColorStop(1, color.blue700.value);
  context.fillStyle = top;
  context.fillRect(0, 0, PICTURE_WIDTH, PICTURE_HEIGHT);

  // Film grain over the top.
  const pattern = context.createPattern(grainTile(), "repeat");
  if (pattern) {
    context.save();
    context.globalAlpha = 0.12;
    context.globalCompositeOperation = "soft-light";
    context.fillStyle = pattern;
    context.fillRect(0, 0, PICTURE_WIDTH, TOP_HEIGHT);
    context.restore();
  }

  // The mark, white on the black top.
  const markWidth = 150;
  drawMark(context, rtl ? PICTURE_WIDTH - MARGIN - markWidth : MARGIN, 84, markWidth, color.white.value);

  context.textBaseline = "alphabetic";
  context.textAlign = align;
  context.direction = text.dir;
  context.fillStyle = color.white.value;
  context.font = font(500, 46, family);
  context.fillText(text.title, start, 250);
  context.font = font(400, 168, family);
  context.direction = "ltr";
  context.fillText(text.count, start, 425);
  context.direction = text.dir;
  fitFont(context, text.countLine, 500, 40, 28, family, PICTURE_WIDTH - 2 * MARGIN);
  context.fillText(text.countLine, start, 488);

  // The white sheet with rounded top corners, square where a browser cannot
  // round them (Safari before 16).
  context.fillStyle = color.white.value;
  if (typeof context.roundRect === "function") {
    context.beginPath();
    context.roundRect(0, TOP_HEIGHT, PICTURE_WIDTH, PICTURE_HEIGHT - TOP_HEIGHT, [SHEET_RADIUS, SHEET_RADIUS, 0, 0]);
    context.fill();
  } else {
    context.fillRect(0, TOP_HEIGHT, PICTURE_WIDTH, PICTURE_HEIGHT - TOP_HEIGHT);
  }

  text.words.forEach((word, index) => {
    const { x, y } = cellOrigin(index, text.dir);
    context.textAlign = align;
    context.fillStyle = color.black.value;
    context.direction = "rtl";
    fitFont(context, word.term, 500, 58, 34, family, COLUMN_WIDTH);
    context.fillText(word.term, x, y + 64);
    context.direction = "ltr";
    context.fillStyle = color.inkMuted.value;
    fitFont(context, word.transliteration, 400, 30, 22, family, COLUMN_WIDTH);
    context.fillText(word.transliteration, x, y + 116);
  });

  context.direction = text.dir;
  context.textAlign = align;
  if (text.more) {
    const rows = Math.ceil(text.words.length / 2);
    context.fillStyle = color.inkSoft.value;
    context.font = font(500, 32, family);
    context.fillText(text.more, start, GRID_TOP + rows * ROW_HEIGHT + 36);
  }

  // At the foot, a small mark and the link side by side, centred.
  const footY = PICTURE_HEIGHT - 64;
  const footMark = 64;
  const footGap = 20;
  context.fillStyle = color.black.value;
  context.font = font(500, 34, family);
  context.direction = "ltr";
  context.textAlign = "left";
  const linkWidth = context.measureText(text.link).width;
  const footStart = (PICTURE_WIDTH - (footMark + footGap + linkWidth)) / 2;
  const markTall = (markHeight(MARK_SHAPES.full) * footMark) / MARK_SHAPES.full.width;
  drawMark(context, footStart, footY - 12 - markTall / 2, footMark, color.black.value);
  context.fillText(text.link, footStart + footMark + footGap, footY);
}

/**
 * Makes the picture as a PNG. Waits for the fonts first, so the canvas
 * draws with Albert Sans and Readex Pro and not a stand-in.
 */
export async function makePicture(input: PictureText): Promise<Blob> {
  const text = { ...input, fontFamily: input.fontFamily ?? getComputedStyle(document.body).fontFamily };
  if (document.fonts) {
    const sample = [text.title, text.countLine, ...text.words.map((word) => word.term)].join(" ");
    await Promise.all([
      document.fonts.load(font(500, 46, text.fontFamily), sample),
      document.fonts.load(font(400, 30, text.fontFamily), sample),
    ]).catch(() => undefined);
  }
  const canvas = document.createElement("canvas");
  canvas.width = PICTURE_WIDTH;
  canvas.height = PICTURE_HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot draw the picture.");
  drawPicture(context, text);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The picture could not be made."))), "image/png");
  });
}
