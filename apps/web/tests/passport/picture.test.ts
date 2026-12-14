import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PICTURE_HEIGHT,
  PICTURE_LINK,
  PICTURE_WIDTH,
  PICTURE_WORDS,
  type PictureText,
  cellOrigin,
  drawPicture,
  makePicture,
  pictureWords,
} from "@/lib/passport/picture";

// jsdom has no canvas, so these tests draw on a stand-in that records every
// piece of text with its font, alignment and direction. Text is measured as
// a little over half its font size for each character.

type Drawn = {
  text: string;
  x: number;
  y: number;
  size: number;
  align: string;
  direction: string;
};

function fakeContext({ canRound = true } = {}) {
  const texts: Drawn[] = [];
  const fillRect = vi.fn();
  const context = {
    font: "10px sans-serif",
    textAlign: "start",
    textBaseline: "alphabetic",
    direction: "inherit",
    fillStyle: "#000000" as unknown,
    strokeStyle: "#000000" as unknown,
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    miterLimit: 10,
    createLinearGradient: () => ({ addColorStop: () => undefined }),
    createPattern: () => ({}),
    createImageData: (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4) }),
    putImageData: () => undefined,
    fillRect,
    save: () => undefined,
    restore: () => undefined,
    translate: () => undefined,
    scale: () => undefined,
    stroke: () => undefined,
    beginPath: () => undefined,
    fill: () => undefined,
    roundRect: canRound ? vi.fn() : undefined,
    measureText(text: string) {
      return { width: text.length * size(this.font) * 0.55 };
    },
    fillText(text: string, x: number, y: number) {
      texts.push({ text, x, y, size: size(this.font), align: this.textAlign, direction: this.direction });
    },
  };
  return { context: context as unknown as CanvasRenderingContext2D, texts, fillRect, roundRect: context.roundRect };
}

function size(font: string): number {
  return Number(/(\d+)px/.exec(font)?.[1]);
}

function words(count: number) {
  return Array.from({ length: count }, (_, index) => ({ term: `كلمة${index}`, transliteration: `word ${index}` }));
}

function pictureText(dir: "ltr" | "rtl", wordCount = PICTURE_WORDS, more: string | null = "and 6 more"): PictureText {
  return {
    dir,
    title: dir === "ltr" ? "My Word passport" : "جواز كلماتي",
    count: "14",
    countLine: dir === "ltr" ? "of 138 heritage words" : "من 138 كلمة تراثية",
    more,
    words: words(wordCount),
    link: PICTURE_LINK,
    fontFamily: "sans-serif",
  };
}

function find(texts: Drawn[], text: string): Drawn {
  const found = texts.find((drawn) => drawn.text === text);
  if (!found) throw new Error(`"${text}" was not drawn`);
  return found;
}

beforeEach(() => {
  // The film grain is drawn on a small canvas of its own; without a
  // context it is left blank.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  // jsdom has no Path2D; the mark only needs something to stroke.
  vi.stubGlobal(
    "Path2D",
    class {
      constructor(readonly path: string) {}
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("pictureWords", () => {
  it("shows the first eight words and counts the rest", () => {
    const { shown, more } = pictureWords(Array.from({ length: 14 }, (_, index) => index));
    expect(shown).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(more).toBe(6);
  });

  it("shows every word when they all fit", () => {
    expect(pictureWords(["gahwa", "dallah"])).toEqual({ shown: ["gahwa", "dallah"], more: 0 });
    expect(pictureWords([])).toEqual({ shown: [], more: 0 });
  });
});

describe("cellOrigin", () => {
  it("fills two columns along the reading direction, starting at the margin", () => {
    expect(cellOrigin(0, "ltr").x).toBe(72);
    expect(cellOrigin(0, "rtl").x).toBe(PICTURE_WIDTH - 72);
    expect(cellOrigin(1, "ltr").x).toBeGreaterThan(cellOrigin(0, "ltr").x);
    expect(cellOrigin(1, "rtl").x).toBeLessThan(cellOrigin(0, "rtl").x);
    expect(cellOrigin(1, "ltr").y).toBe(cellOrigin(0, "ltr").y);
    expect(cellOrigin(2, "ltr")).toEqual({ x: 72, y: cellOrigin(0, "ltr").y + 144 });
  });

  it("mirrors an Arabic picture exactly", () => {
    for (let index = 0; index < PICTURE_WORDS; index += 1) {
      const ltr = cellOrigin(index, "ltr");
      const rtl = cellOrigin(index, "rtl");
      expect(rtl).toEqual({ x: PICTURE_WIDTH - ltr.x, y: ltr.y });
    }
  });
});

describe("drawPicture", () => {
  it("draws the title, the count, every word, the words left over and the link", () => {
    const { context, texts } = fakeContext();
    const text = pictureText("ltr");
    drawPicture(context, text);
    for (const line of [text.title, text.count, text.countLine, "and 6 more", PICTURE_LINK]) {
      find(texts, line);
    }
    for (const word of text.words) {
      expect(find(texts, word.term).direction).toBe("rtl");
      expect(find(texts, word.transliteration).direction).toBe("ltr");
    }
    for (const drawn of texts) {
      expect(drawn.x).toBeGreaterThanOrEqual(0);
      expect(drawn.x).toBeLessThanOrEqual(PICTURE_WIDTH);
      expect(drawn.y).toBeGreaterThan(0);
      expect(drawn.y).toBeLessThanOrEqual(PICTURE_HEIGHT);
    }
  });

  it("starts an English picture on the left and an Arabic one on the right", () => {
    const english = fakeContext();
    drawPicture(english.context, pictureText("ltr"));
    expect(find(english.texts, "My Word passport")).toMatchObject({ x: 72, align: "left", direction: "ltr" });

    const arabic = fakeContext();
    drawPicture(arabic.context, pictureText("rtl"));
    expect(find(arabic.texts, "جواز كلماتي")).toMatchObject({ x: PICTURE_WIDTH - 72, align: "right", direction: "rtl" });
    expect(find(arabic.texts, "كلمة0")).toMatchObject({ x: PICTURE_WIDTH - 72, align: "right" });
    // Digits and the link read left to right in both.
    expect(find(arabic.texts, "14").direction).toBe("ltr");
    expect(find(arabic.texts, PICTURE_LINK)).toMatchObject({ align: "left", direction: "ltr" });
    expect(find(arabic.texts, PICTURE_LINK).x).toBe(find(english.texts, PICTURE_LINK).x);
  });

  it("keeps the last row of words clear of the line under it, and that line clear of the link", () => {
    const { context, texts } = fakeContext();
    const text = pictureText("ltr");
    drawPicture(context, text);
    const lastWord = find(texts, text.words[PICTURE_WORDS - 1].transliteration);
    const more = find(texts, "and 6 more");
    const link = find(texts, PICTURE_LINK);
    // A baseline sits about a font size under the top of its line.
    expect(more.y - more.size).toBeGreaterThan(lastWord.y);
    expect(link.y - link.size).toBeGreaterThan(more.y);
  });

  it("puts the link in the middle at the foot", () => {
    const { context, texts } = fakeContext();
    drawPicture(context, pictureText("ltr"));
    const link = find(texts, PICTURE_LINK);
    const width = PICTURE_LINK.length * link.size * 0.55;
    // The mark and a gap (84 px) sit before the link; together they centre.
    const start = link.x - 84;
    expect(Math.round(start + (84 + width) / 2)).toBe(PICTURE_WIDTH / 2);
    expect(link.y).toBe(PICTURE_HEIGHT - 64);
  });

  it("shrinks a long word to fit its column, but not below a readable size", () => {
    const { context, texts } = fakeContext();
    const text = pictureText("ltr", 2, null);
    text.words = [
      { term: "قهوة", transliteration: "gahwa" },
      { term: "ا".repeat(40), transliteration: "a very long way of saying a short word" },
    ];
    drawPicture(context, text);
    expect(find(texts, "قهوة").size).toBe(58);
    expect(find(texts, "gahwa").size).toBe(30);
    expect(find(texts, "ا".repeat(40)).size).toBe(34);
    expect(find(texts, "a very long way of saying a short word").size).toBe(22);
  });

  it("draws no line under the words when every word fits", () => {
    const { context, texts } = fakeContext();
    const text = pictureText("ltr", 3, null);
    drawPicture(context, text);
    const shown = new Set([text.title, text.count, text.countLine, PICTURE_LINK]);
    for (const word of text.words) {
      shown.add(word.term);
      shown.add(word.transliteration);
    }
    expect(texts.map((drawn) => drawn.text).sort()).toEqual([...shown].sort());
  });

  it("rounds the sheet's top corners, and squares them where the browser cannot round", () => {
    const round = fakeContext();
    drawPicture(round.context, pictureText("ltr"));
    expect(round.roundRect).toHaveBeenCalledWith(0, 540, PICTURE_WIDTH, PICTURE_HEIGHT - 540, [40, 40, 0, 0]);

    const square = fakeContext({ canRound: false });
    drawPicture(square.context, pictureText("ltr"));
    expect(square.fillRect).toHaveBeenCalledWith(0, 540, PICTURE_WIDTH, PICTURE_HEIGHT - 540);
  });
});

describe("makePicture", () => {
  let canvasContext: CanvasRenderingContext2D | null;
  let blob: Blob | null;

  beforeEach(() => {
    canvasContext = fakeContext().context;
    blob = new Blob(["picture"], { type: "image/png" });
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockImplementation(
      () => canvasContext as unknown as RenderingContext,
    );
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((callback) => callback(blob));
    document.body.style.fontFamily = '"Albert Sans", sans-serif';
  });

  afterEach(() => {
    document.body.style.fontFamily = "";
    delete (document as { fonts?: unknown }).fonts;
  });

  function withFonts(load: (font: string, text: string) => Promise<unknown>) {
    const spy = vi.fn(load);
    Object.defineProperty(document, "fonts", { value: { load: spy }, configurable: true });
    return spy;
  }

  it("waits for the page's fonts, then makes a PNG of the picture's size", async () => {
    const load = withFonts(() => Promise.resolve([]));
    const text = pictureText("ltr");
    delete text.fontFamily;
    await expect(makePicture(text)).resolves.toBe(blob);
    const family = getComputedStyle(document.body).fontFamily;
    expect(family).toContain("Albert Sans");
    expect(load).toHaveBeenCalledWith(`500 46px ${family}`, expect.stringContaining("My Word passport"));
    expect(load).toHaveBeenCalledWith(`400 30px ${family}`, expect.stringContaining("كلمة0"));
    const canvas = vi.mocked(HTMLCanvasElement.prototype.toBlob).mock.contexts[0] as HTMLCanvasElement;
    expect([canvas.width, canvas.height]).toEqual([PICTURE_WIDTH, PICTURE_HEIGHT]);
    expect(vi.mocked(HTMLCanvasElement.prototype.toBlob).mock.calls[0][1]).toBe("image/png");
  });

  it("still makes the picture when a font does not load", async () => {
    withFonts(() => Promise.reject(new Error("offline")));
    await expect(makePicture(pictureText("rtl"))).resolves.toBe(blob);
  });

  it("says so when the browser cannot draw", async () => {
    canvasContext = null;
    await expect(makePicture(pictureText("ltr"))).rejects.toThrow("This browser cannot draw the picture.");
  });

  it("says so when the browser cannot turn the drawing into a picture", async () => {
    blob = null;
    await expect(makePicture(pictureText("ltr"))).rejects.toThrow("The picture could not be made.");
  });
});
