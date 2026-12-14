import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sharePicture } from "@/lib/passport/sharePicture";

const PICTURE = new Blob(["picture"], { type: "image/png" });
const OPTIONS = {
  fileName: "rawi-word-passport.png",
  title: "My Word passport",
  text: "I collected 3 heritage words from Al Dhafra on Rawi. https://rawi-captions.vercel.app",
};

const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
let saved: { href: string; download: string; inPage: boolean }[];

// jsdom has no share sheet; these stand in for a phone's.
function phoneShares(share: (data: ShareData) => Promise<void>, canShare = true) {
  const shareSpy = vi.fn(share);
  Object.defineProperty(navigator, "share", { value: shareSpy, configurable: true });
  Object.defineProperty(navigator, "canShare", { value: vi.fn(() => canShare), configurable: true });
  return shareSpy;
}

beforeEach(() => {
  saved = [];
  // Clicking a download link records it; jsdom cannot download.
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    saved.push({ href: this.href, download: this.download, inPage: document.body.contains(this) });
  });
  URL.createObjectURL = vi.fn(() => "blob:https://rawi-captions.vercel.app/picture");
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  URL.createObjectURL = original.create;
  URL.revokeObjectURL = original.revoke;
  delete (navigator as { share?: unknown }).share;
  delete (navigator as { canShare?: unknown }).canShare;
});

describe("sharePicture", () => {
  it("opens the share sheet with the picture, its title and the link", async () => {
    const share = phoneShares(() => Promise.resolve());
    await expect(sharePicture(PICTURE, OPTIONS)).resolves.toBe("shared");
    expect(share).toHaveBeenCalledTimes(1);
    const data = share.mock.calls[0][0];
    expect(data.title).toBe(OPTIONS.title);
    expect(data.text).toBe(OPTIONS.text);
    expect(data.files).toHaveLength(1);
    expect(data.files?.[0].name).toBe("rawi-word-passport.png");
    expect(data.files?.[0].type).toBe("image/png");
    expect(saved).toEqual([]);
  });

  it("calls the share sheet before waiting on anything, while the press still counts", () => {
    const share = phoneShares(() => new Promise(() => undefined));
    void sharePicture(PICTURE, OPTIONS);
    expect(share).toHaveBeenCalledTimes(1);
  });

  it("does nothing more when the visitor closes the share sheet", async () => {
    phoneShares(() => Promise.reject(new DOMException("Share canceled", "AbortError")));
    await expect(sharePicture(PICTURE, OPTIONS)).resolves.toBe("cancelled");
    expect(saved).toEqual([]);
  });

  it("saves the picture when the phone refuses to share it", async () => {
    phoneShares(() => Promise.reject(new DOMException("Not allowed", "NotAllowedError")));
    await expect(sharePicture(PICTURE, OPTIONS)).resolves.toBe("saved");
    expect(saved).toEqual([
      { href: "blob:https://rawi-captions.vercel.app/picture", download: "rawi-word-passport.png", inPage: true },
    ]);
    expect(document.querySelector("a[download]")).toBeNull();
  });

  it("saves the picture where the browser cannot share files", async () => {
    const share = phoneShares(() => Promise.resolve(), false);
    await expect(sharePicture(PICTURE, OPTIONS)).resolves.toBe("saved");
    expect(share).not.toHaveBeenCalled();
    expect(saved).toHaveLength(1);
  });

  it("saves the picture where the browser has no share sheet", async () => {
    await expect(sharePicture(PICTURE, OPTIONS)).resolves.toBe("saved");
    expect(vi.mocked(URL.createObjectURL)).toHaveBeenCalledWith(PICTURE);
    expect(saved).toHaveLength(1);
  });

  it("lets go of a saved picture after a minute", async () => {
    vi.useFakeTimers();
    await sharePicture(PICTURE, OPTIONS);
    vi.advanceTimersByTime(59_000);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_000);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:https://rawi-captions.vercel.app/picture");
  });

  it("says it failed when the picture can be neither shared nor saved", async () => {
    vi.mocked(URL.createObjectURL).mockImplementation(() => {
      throw new Error("out of memory");
    });
    await expect(sharePicture(PICTURE, OPTIONS)).resolves.toBe("failed");
  });

  it("shares a picture without a type as a PNG", async () => {
    const share = phoneShares(() => Promise.resolve());
    await sharePicture(new Blob(["picture"]), OPTIONS);
    expect(share.mock.calls[0][0].files?.[0].type).toBe("image/png");
  });
});
