import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef, useState, ViewTransition } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  Backdrop,
  type BackdropHandle,
  CardCarousel,
  DragSheet,
  Morph,
  SheetHost,
  StampPress,
  swapInPlace,
} from "@/components/ui";
import { angleForLoudness, OPEN_ANGLE } from "@/design/mark";
import { LanguageProvider, useLanguage } from "@/i18n/LanguageProvider";

type StartViewTransition = (update: () => void) => { ready: Promise<void>; finished: Promise<void> };
// The browser's own type has overloads; the stand-ins below take a callback only.
const doc = document as unknown as { startViewTransition?: StartViewTransition };

afterEach(() => {
  cleanup();
  delete doc.startViewTransition;
  window.localStorage.clear();
  document.documentElement.removeAttribute("lang");
  document.documentElement.removeAttribute("dir");
});

/** A stand-in for the browser's view transitions: the update runs a moment later, as in a browser. */
function fakeViewTransitions() {
  const started = vi.fn();
  doc.startViewTransition = (update) => {
    started();
    const done = Promise.resolve().then(update);
    return { ready: done, finished: done };
  };
  return started;
}

describe("swapInPlace", () => {
  it("makes the change at once where the browser has no view transitions", () => {
    const change = vi.fn();
    swapInPlace(change);
    expect(change).toHaveBeenCalledTimes(1);
  });

  it("makes the change inside a view transition where there is one", async () => {
    const started = fakeViewTransitions();
    const change = vi.fn();
    swapInPlace(change);
    expect(started).toHaveBeenCalledTimes(1);
    expect(change).not.toHaveBeenCalled();
    await Promise.resolve();
    await Promise.resolve();
    expect(change).toHaveBeenCalledTimes(1);
  });

  it("still makes the change when the view transition fails to start", () => {
    doc.startViewTransition = () => {
      throw new Error("not now");
    };
    const change = vi.fn();
    swapInPlace(change);
    expect(change).toHaveBeenCalledTimes(1);
  });

  it("swaps the app language in one transition", async () => {
    const started = fakeViewTransitions();
    function Probe() {
      const { lang, setLang } = useLanguage();
      return (
        <button type="button" onClick={() => setLang(lang === "en" ? "ar" : "en")}>
          {lang}
        </button>
      );
    }
    window.history.replaceState(null, "", "/gallery");
    render(
      <LanguageProvider>
        <Probe />
      </LanguageProvider>,
    );
    await act(async () => {
      screen.getByRole("button").click();
      await Promise.resolve();
    });
    expect(started).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button").textContent).toBe("ar");
    expect(document.documentElement.dir).toBe("rtl");
  });

  it("keeps a language chosen while storage refuses it, until the page closes", () => {
    function Probe() {
      const { lang, setLang } = useLanguage();
      return (
        <button type="button" onClick={() => setLang(lang === "en" ? "ar" : "en")}>
          {lang}
        </button>
      );
    }
    window.history.replaceState(null, "", "/gallery");
    window.localStorage.setItem("rawi.lang", "en");
    const refuse = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Storage is blocked", "SecurityError");
    });
    render(
      <LanguageProvider>
        <Probe />
      </LanguageProvider>,
    );
    act(() => screen.getByRole("button").click());
    expect(screen.getByRole("button").textContent).toBe("ar");
    act(() => screen.getByRole("button").click());
    expect(screen.getByRole("button").textContent).toBe("en");
    // Once storage takes a choice again, the stored choice leads.
    refuse.mockRestore();
    act(() => screen.getByRole("button").click());
    expect(screen.getByRole("button").textContent).toBe("ar");
    expect(window.localStorage.getItem("rawi.lang")).toBe("ar");
  });
});

describe("sheets follow the finger", () => {
  beforeEach(() => {
    // jsdom lays nothing out and has no pointer capture.
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(400);
    HTMLElement.prototype.setPointerCapture = vi.fn();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.removeAttribute("data-sheet-open");
    document.body.removeAttribute("data-sheet-host");
  });

  function Screen({ onClose }: { onClose?: () => void }) {
    const [open, setOpen] = useState(false);
    return (
      <SheetHost>
        <button type="button" onClick={() => setOpen(true)}>
          Open
        </button>
        <DragSheet
          open={open}
          onClose={() => {
            onClose?.();
            setOpen(false);
          }}
          label="Word"
        >
          <p>Inside</p>
        </DragSheet>
      </SheetHost>
    );
  }

  function dragFrom(sheet: HTMLElement, moves: number[]) {
    fireEvent.pointerDown(sheet, { clientY: 100, pointerId: 1 });
    for (const y of moves) fireEvent.pointerMove(sheet, { clientY: 100 + y, pointerId: 1 });
    fireEvent.pointerUp(sheet, { clientY: 100 + moves[moves.length - 1], pointerId: 1 });
  }

  it("marks the page so the ground behind it turns black while a sheet is open", () => {
    const { container, unmount } = render(<Screen />);
    const page = container.firstElementChild as HTMLElement;
    expect(document.body.hasAttribute("data-sheet-host")).toBe(true);
    expect(document.body.hasAttribute("data-sheet-open")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(document.body.hasAttribute("data-sheet-open")).toBe(true);
    expect(page.className).toMatch(/sunk/);
    act(() => {
      fireEvent.keyDown(document, { key: "Escape" });
    });
    expect(document.body.hasAttribute("data-sheet-open")).toBe(false);
    expect(page.className).not.toMatch(/sunk/);
    unmount();
    expect(document.body.hasAttribute("data-sheet-host")).toBe(false);
  });

  it("brings the page back with the finger and snaps back when let go early", () => {
    const onClose = vi.fn();
    const { container } = render(<Screen onClose={onClose} />);
    const page = container.firstElementChild as HTMLElement;
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    const sheet = screen.getByRole("dialog", { name: "Word" });
    const layer = sheet.parentElement as HTMLElement;
    // A slow drag: each event comes 200 ms after the one before (jsdom
    // stamps events with Date.now()).
    let now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => (now += 200));
    fireEvent.pointerDown(sheet, { clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(sheet, { clientY: 150, pointerId: 1 });
    fireEvent.pointerMove(sheet, { clientY: 200, pointerId: 1 });
    // A quarter of the 400 px sheet: the page is a quarter of the way back.
    expect(page.style.getPropertyValue("--sheet-follow")).toBe("0.250");
    expect(layer.style.getPropertyValue("--pull")).toBe("0.250");
    expect(page.className).toMatch(/following/);
    fireEvent.pointerUp(sheet, { clientY: 200, pointerId: 1 });
    // Under 28 percent and slow: the sheet stays, the page sinks again.
    expect(onClose).not.toHaveBeenCalled();
    expect(page.style.getPropertyValue("--sheet-follow")).toBe("0");
    expect(layer.style.getPropertyValue("--pull")).toBe("0");
    expect(sheet.style.getPropertyValue("--drag")).toBe("0px");
    expect(page.className).not.toMatch(/following/);
  });

  it("stretches past its top with resistance instead of following one for one", () => {
    render(<Screen />);
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    const sheet = screen.getByRole("dialog", { name: "Word" });
    fireEvent.pointerDown(sheet, { clientY: 300, pointerId: 1 });
    fireEvent.pointerMove(sheet, { clientY: 200, pointerId: 1 });
    const lift = Number.parseFloat(sheet.style.getPropertyValue("--drag"));
    expect(lift).toBeLessThan(0);
    expect(lift).toBeGreaterThan(-30);
  });

  it("closes from where the finger let go once pulled far enough", () => {
    const onClose = vi.fn();
    render(<Screen onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    const sheet = screen.getByRole("dialog", { name: "Word" });
    act(() => dragFrom(sheet, [60, 120, 160]));
    expect(onClose).toHaveBeenCalledTimes(1);
    // The leaving sheet keeps the finger's offset; it is not pulled back up first.
    expect(sheet.style.getPropertyValue("--drag")).toBe("160px");
  });
});

describe("the carousel and its pager", () => {
  beforeEach(() => {
    HTMLElement.prototype.setPointerCapture = vi.fn();
  });

  it("shows its own pager when asked, reading the same position as the cards", () => {
    render(
      <CardCarousel index={1} onIndexChange={() => undefined} label="Your Voice cards" pager={{ onAdd: () => undefined, addLabel: "Add" }}>
        {[<p key="a">A</p>, <p key="b">B</p>, <p key="c">C</p>]}
      </CardCarousel>,
    );
    const group = screen.getByRole("group", { name: "Your Voice cards" });
    expect(group.style.getPropertyValue("--pos")).toBe("1");
    // The pager sits inside the carousel, so it inherits the live position.
    const pager = group.querySelector("[class*='pager']") as HTMLElement;
    expect(pager).not.toBeNull();
    expect(pager.style.getPropertyValue("--active")).toBe("1");
    expect(screen.getByRole("button", { name: "Add" })).toBeTruthy();
  });

  it("moves the position with the finger in fractions, then snaps to a card", () => {
    const onIndexChange = vi.fn();
    render(
      <CardCarousel index={0} onIndexChange={onIndexChange} label="Your Voice cards" pager>
        {[<p key="a">A</p>, <p key="b">B</p>, <p key="c">C</p>]}
      </CardCarousel>,
    );
    const group = screen.getByRole("group", { name: "Your Voice cards" });
    const track = group.firstElementChild as HTMLElement;
    fireEvent.pointerDown(track, { clientX: 300, pointerId: 1, pointerType: "touch" });
    fireEvent.pointerMove(track, { clientX: 250, pointerId: 1, pointerType: "touch" });
    fireEvent.pointerMove(track, { clientX: 185, pointerId: 1, pointerType: "touch" });
    // 115 px of the 230 px card travel: half way to the next card.
    expect(group.style.getPropertyValue("--pos")).toBe("0.5000");
    expect(group.className).toMatch(/dragging/);
    fireEvent.pointerUp(track, { clientX: 185, pointerId: 1, pointerType: "touch" });
    expect(group.className).not.toMatch(/dragging/);
    expect(onIndexChange).toHaveBeenCalledWith(1);
  });
});

describe("the living gradient", () => {
  const css = readFileSync(join(__dirname, "..", "..", "components", "ui", "Backdrop.module.css"), "utf8");
  /** The first rule whose selector is exactly this one, at the start of a line. */
  const rule = (selector: string, from = css) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?:^|\\n)[ \\t]*${escaped} \\{[^}]*\\}`).exec(from)?.[0] ?? "";
  };

  it("takes the speaker's loudness as one level, from silence to a full voice", () => {
    const ground = createRef<BackdropHandle>();
    const { container } = render(<Backdrop gradient="homeTop" alive ref={ground} />);
    const root = container.firstElementChild as HTMLElement;
    const level = () => Number(root.style.getPropertyValue("--level"));
    act(() => ground.current?.setLoudness(0));
    expect(level()).toBe(0);
    // Normal speech sits in the middle: the level follows the mark's own
    // decibel scale, not the raw RMS (which would be 0.03 here).
    const speech = 10 ** (-30 / 20);
    act(() => ground.current?.setLoudness(speech));
    expect(level()).toBeCloseTo(angleForLoudness(speech) / OPEN_ANGLE, 3);
    expect(level()).toBeGreaterThan(0.5);
    expect(level()).toBeLessThan(0.65);
    act(() => ground.current?.setLoudness(1));
    expect(level()).toBe(1);
  });

  it("swells, lifts and brightens with that level, and keeps only the brightening with reduced motion", () => {
    expect(rule(".base")).toContain("scale: calc(1 + var(--level) * 0.05);");
    expect(rule(".base")).toContain("translate: 0 calc(var(--level) * -1.5%);");
    expect(rule(".glow")).toContain("opacity: calc(var(--level) * 0.9);");
    const reduced = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(rule(".alive .base", reduced)).toContain("animation: none;");
    expect(rule(".base", reduced)).toMatch(/scale: none;\s*translate: none;/);
    expect(rule(".glow", reduced)).toContain("transform: none;");
  });
});

describe("shared elements", () => {
  it("give the browser a named shared element that only morphs, in the Rawi timing", () => {
    const element = Morph({ name: "card-7", children: <p>Card</p> });
    expect(element.type).toBe(ViewTransition);
    expect(element.props).toMatchObject({ name: "card-7", share: "rawi-morph", default: "none" });
    const { container } = render(element);
    // No wrapper: the child is the element the browser morphs.
    expect(container.firstElementChild).toBe(screen.getByText("Card"));
    expect(container.firstElementChild?.tagName).toBe("P");
    const globals = readFileSync(join(__dirname, "..", "..", "app", "globals.css"), "utf8");
    expect(globals).toContain("::view-transition-group(.rawi-morph)");
  });
});

describe("global motion rules", () => {
  const css = readFileSync(join(__dirname, "..", "..", "app", "globals.css"), "utf8");

  it("lets taps through to the page while a view transition runs", () => {
    expect(css).toMatch(/::view-transition \{\s*pointer-events: none;/);
  });

  it("puts black behind a page that sinks under a sheet", () => {
    expect(css).toMatch(/body\[data-sheet-open\] \{\s*background-color: var\(--color-black\);/);
  });
});

describe("passport stamps", () => {
  it("shows a stamp already pressed unless asked to play", () => {
    render(
      <StampPress angle={-4}>
        <span>بشت</span>
      </StampPress>,
    );
    const stamp = screen.getByText("بشت").parentElement as HTMLElement;
    expect(stamp.className).not.toMatch(/play/);
    expect(stamp.style.getPropertyValue("--stamp-angle")).toBe("-4deg");
  });

  it("presses in after its delay and says when it has landed", () => {
    const onPressed = vi.fn();
    render(
      <StampPress play angle={3} delay={140} onPressed={onPressed}>
        <span className="inner">غاف</span>
      </StampPress>,
    );
    const inner = screen.getByText("غاف");
    const stamp = inner.parentElement as HTMLElement;
    expect(stamp.className).toMatch(/play/);
    expect(stamp.style.animationDelay).toBe("140ms");
    expect(stamp.style.getPropertyValue("--stamp-angle")).toBe("3deg");
    // jsdom has no AnimationEvent, so React listens for the prefixed name.
    const animationEnd = (el: Element) => el.dispatchEvent(new Event("webkitAnimationEnd", { bubbles: true }));
    // An animation inside the stamp is not the stamp landing.
    act(() => {
      animationEnd(inner);
    });
    expect(onPressed).not.toHaveBeenCalled();
    act(() => {
      animationEnd(stamp);
    });
    expect(onPressed).toHaveBeenCalledTimes(1);
  });

  it("moves only scale, turn and opacity, and only fades in with reduced motion", () => {
    const css = readFileSync(join(__dirname, "..", "..", "components", "ui", "StampPress.module.css"), "utf8");
    const press = css.slice(css.indexOf("@keyframes press"), css.indexOf("@media"));
    expect(press).toMatch(/scale: var\(--scale-stamp-from\)/);
    expect(press).toMatch(/var\(--distance-stamp-turn\)/);
    expect(press).not.toMatch(/transform|translate|top:|left:/);
    const reduced = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced).toMatch(/animation-name: appear/);
    const appear = css.slice(css.indexOf("@keyframes appear"));
    expect(appear).not.toMatch(/scale|rotate|translate|transform/);
  });
});
