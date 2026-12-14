import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef, useState } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  Backdrop,
  Button,
  CaptionLine,
  CaptionList,
  CardCarousel,
  ChoiceGroup,
  CodeField,
  DragSheet,
  ErrorState,
  FloatingPill,
  formatNumber,
  InfoRows,
  Keypad,
  LoadingState,
  type MarkHandle,
  QrCode,
  Segmented,
  SheetHost,
  Tabs,
} from "@/components/ui";
import { findTermSpans } from "@/lib/glossary/match";

afterEach(cleanup);

describe("motion read in script", () => {
  it("takes durations and distances from the token file, not the built CSS", () => {
    // The CSS minifier may write 700ms as .7s, which parseFloat reads as 0.7.
    for (const file of ["components/ui/Caption.tsx", "components/ui/Carousel.tsx"]) {
      const source = readFileSync(join(__dirname, "..", "..", file), "utf8");
      expect(source).not.toMatch(/parseFloat\(getComputedStyle/);
    }
  });
});

describe("Backdrop", () => {
  it("gives only the Welcome ground its streaks and its darker and lighter grain", () => {
    const parts = (gradient: "welcome" | "homeTop") => {
      const { container } = render(<Backdrop gradient={gradient} grain="dark" grid="dark" alive />);
      const root = container.firstElementChild as HTMLElement;
      const base = root.querySelector('[class*="base"]') as HTMLElement;
      const grain = root.querySelector('[class*="grain"]') as HTMLElement;
      const found = {
        streaks: base.querySelector('[class*="streaks"]') !== null,
        grainFold: /grainFold/.test(grain.className),
        grainDark: /(^|\s)\S*dark\S*/.test(grain.className),
        grid: root.querySelector('[class*="gridDark"]') !== null,
      };
      cleanup();
      return found;
    };
    expect(parts("welcome")).toEqual({ streaks: true, grainFold: true, grainDark: true, grid: true });
    expect(parts("homeTop")).toEqual({ streaks: false, grainFold: false, grainDark: true, grid: true });
  });
});

describe("RollingNumber formats", () => {
  it("groups thousands and writes times as minutes and seconds", () => {
    expect(formatNumber(1234)).toBe("1,234");
    expect(formatNumber(7)).toBe("7");
    expect(formatNumber(42, "time")).toBe("0:42");
    expect(formatNumber(125, "time")).toBe("2:05");
  });
});

describe("CaptionLine", () => {
  const text = "قدموا لنا تمر الخلاص ويا القهوة.";
  const marks = findTermSpans(text).map((s) => ({ start: s.start, end: s.end, id: s.termId }));

  it("marks heritage words and stops the mark before a full stop", () => {
    const { container } = render(<CaptionLine text={text} final marks={marks} animate={false} />);
    const marked = [...container.querySelectorAll("mark")].map((m) => m.textContent);
    expect(marked).toContain("القهوة");
    expect(marked.every((word) => !word?.endsWith("."))).toBe(true);
    // The words still read as one line of text.
    expect(container.querySelector("p[lang='ar']")?.textContent?.startsWith(text)).toBe(true);
  });

  it("makes heritage words buttons when they open the word sheet", () => {
    const onMarkClick = vi.fn();
    render(<CaptionLine text={text} final marks={marks} animate={false} onMarkClick={onMarkClick} />);
    fireEvent.click(screen.getByRole("button", { name: "القهوة" }));
    expect(onMarkClick).toHaveBeenCalledWith("gahwa", expect.any(HTMLElement));
  });

  it("reads the last final line once in a live region", () => {
    render(
      <CaptionList label="Captions" announce={text}>
        <CaptionLine text={text} final animate={false} />
      </CaptionList>,
    );
    expect(screen.getByRole("region", { name: "Captions" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe(text);
  });

  it("keeps following new lines through its own smooth scroll, and stops when the reader scrolls up", async () => {
    const { rerender } = render(
      <CaptionList label="Captions">
        <p>one</p>
      </CaptionList>,
    );
    const box = screen.getByRole("region", { name: "Captions" });
    let height = 1000;
    Object.defineProperty(box, "scrollHeight", { get: () => height });
    Object.defineProperty(box, "clientHeight", { get: () => 400 });
    const scrollTo = vi.fn();
    box.scrollTo = scrollTo as unknown as typeof box.scrollTo;
    const scroll = (top: number) => {
      box.scrollTop = top;
      fireEvent.scroll(box);
    };
    const addLine = async (text: string, extra: number) => {
      height += extra;
      rerender(
        <CaptionList label="Captions">
          <p>one</p>
          <p>{text}</p>
        </CaptionList>,
      );
      await act(async () => {});
    };
    scroll(600);
    await addLine("two", 302);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    // The first steps of the list's own smooth scroll are still far from the bottom.
    scroll(610);
    scroll(636);
    await addLine("three", 40);
    expect(scrollTo).toHaveBeenCalledTimes(2);
    // The reader scrolls up to read: the list stays put.
    scroll(300);
    await addLine("four", 40);
    expect(scrollTo).toHaveBeenCalledTimes(2);
  });

  it("keeps the translation's place while it loads and says when it failed", () => {
    const { container, rerender } = render(<CaptionLine text={text} final translationState="pending" animate={false} />);
    expect(container.querySelectorAll("p")).toHaveLength(2);
    rerender(<CaptionLine text={text} final translationState="pending" translationLines={3} animate={false} />);
    const waiting = container.querySelectorAll("p")[1] as HTMLElement;
    expect(waiting.style.getPropertyValue("--translation-lines")).toBe("3");
    expect(waiting.querySelectorAll("[aria-hidden='true']")).toHaveLength(3);
    rerender(<CaptionLine text={text} final translationState="failed" animate={false} />);
    expect(screen.getByText("This line could not be translated.")).toBeTruthy();
  });
});

describe("Keypad and CodeField", () => {
  it("types digits from a hardware keyboard, but not with a modifier key", () => {
    const onDigit = vi.fn();
    render(<Keypad onDigit={onDigit} onDelete={() => undefined} />);
    fireEvent.keyDown(window, { key: "5" });
    fireEvent.keyDown(window, { key: "1", ctrlKey: true });
    expect(onDigit).toHaveBeenCalledTimes(1);
    expect(onDigit).toHaveBeenCalledWith("5");
  });

  it("leaves typing to a code field that takes it, so no digit is typed twice", () => {
    const onDigit = vi.fn();
    const onChange = vi.fn();
    render(
      <>
        <CodeField value="" label="Room code" onChange={onChange} />
        <Keypad onDigit={onDigit} onDelete={() => undefined} />
      </>,
    );
    const field = screen.getByLabelText("Room code");
    field.focus();
    fireEvent.keyDown(field, { key: "5" });
    expect(onDigit).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: "5" } });
    expect(onChange).toHaveBeenCalledWith("5");
  });

  it("does nothing while disabled", () => {
    const onDigit = vi.fn();
    render(<Keypad onDigit={onDigit} onDelete={() => undefined} disabled />);
    fireEvent.keyDown(window, { key: "5" });
    expect(onDigit).not.toHaveBeenCalled();
    expect((screen.getAllByRole("button")[0] as HTMLButtonElement).disabled).toBe(true);
  });

  it("tells screen readers about a wrong code", () => {
    render(<CodeField value="418021" state="wrong" label="Room code" message="Wrong code. Try again." />);
    expect(screen.getByRole("alert").textContent).toBe("Wrong code. Try again.");
    expect(screen.getByLabelText("Room code").getAttribute("aria-invalid")).toBe("true");
  });
});

describe("controls", () => {
  it("blocks presses while a button is loading", () => {
    const onClick = vi.fn();
    render(
      <Button variant="dark" loading onClick={onClick}>
        Publish
      </Button>,
    );
    const button = screen.getByRole("button");
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
  });

  it("moves the language switch with the arrow keys, mirrored in Arabic", () => {
    const onChange = vi.fn();
    const options = [
      { value: "en", label: "English" },
      { value: "ar", label: "Arabic" },
    ];
    const { rerender } = render(<Segmented label="App language" options={options} value="en" onChange={onChange} />);
    fireEvent.keyDown(screen.getByRole("radiogroup"), { key: "ArrowRight" });
    expect(onChange).toHaveBeenLastCalledWith("ar");
    document.documentElement.dir = "rtl";
    rerender(<Segmented label="App language" options={options} value="en" onChange={onChange} />);
    fireEvent.keyDown(screen.getByRole("radiogroup"), { key: "ArrowLeft" });
    expect(onChange).toHaveBeenLastCalledWith("ar");
    document.documentElement.removeAttribute("dir");
  });

  it("gives every language choice a 44 point box and keeps the underline under the words", () => {
    const options = [
      { value: "en", label: "English", lang: "en" },
      { value: "ur", label: "اردو", lang: "ur" },
    ];
    // jsdom lays nothing out: the button is 44 wide, its words 26.
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const box = (left: number, width: number) => ({ left, width, top: 0, height: 44, right: left + width, bottom: 44, x: left, y: 0, toJSON: () => ({}) });
      if (this.getAttribute("role") === "radiogroup") return box(0, 300) as DOMRect;
      if (this.tagName === "SPAN" && this.parentElement?.dataset.value === "ur") return box(109, 26) as DOMRect;
      if (this.dataset.value === "ur") return box(100, 44) as DOMRect;
      return box(0, 50) as DOMRect;
    });
    render(<Segmented label="Reading language" options={options} value="ur" onChange={() => undefined} />);
    const group = screen.getByRole("radiogroup");
    expect(group.style.getPropertyValue("--seg-x")).toBe("109px");
    expect(group.style.getPropertyValue("--seg-w")).toBe("26");
    expect(screen.getByRole("radio", { name: "اردو" }).firstElementChild?.textContent).toBe("اردو");
    rect.mockRestore();
    const css = readFileSync(join(__dirname, "..", "..", "components/ui/Segmented.module.css"), "utf8");
    const option = /(?:^|\n)\.option \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(option).toMatch(/min-width: var\(--size-hit-min\);/);
    expect(option).toMatch(/min-height: var\(--size-hit-min\);/);
  });

  it("heads a choice group with its title, inside the grey band for cards, and names the group with it", () => {
    const options = [
      { value: "15", label: "15 seconds" },
      { value: "30", label: "30 seconds" },
    ];
    const { rerender } = render(
      <ChoiceGroup title="Length" look="cards" options={options} value="30" onChange={() => undefined} />,
    );
    const heading = screen.getByRole("heading", { level: 2, name: "Length" });
    const group = screen.getByRole("radiogroup", { name: "Length" });
    expect(group.getAttribute("aria-labelledby")).toBe(heading.id);
    expect(group.hasAttribute("aria-label")).toBe(false);
    // The title sits in the band, right above the cards.
    expect(heading.nextElementSibling).toBe(group);
    expect(heading.parentElement?.className).toMatch(/band/);

    rerender(<ChoiceGroup title="Length" options={options} value="30" onChange={() => undefined} />);
    const pillsHeading = screen.getByRole("heading", { level: 2, name: "Length" });
    expect(pillsHeading.nextElementSibling).toBe(screen.getByRole("radiogroup", { name: "Length" }));
    expect(pillsHeading.parentElement?.className).not.toMatch(/band/);

    // A label, when given as well, stays the group's name.
    rerender(
      <ChoiceGroup label="Length of the recording" title="Length" options={options} value="30" onChange={() => undefined} />,
    );
    expect(screen.getByRole("radiogroup", { name: "Length of the recording" }).hasAttribute("aria-labelledby")).toBe(false);
    expect(screen.getByRole("heading", { level: 2, name: "Length" })).toBeTruthy();

    // Without a title nothing changes: no heading, the label names the group.
    rerender(<ChoiceGroup label="Length" look="cards" options={options} value="30" onChange={() => undefined} />);
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.getByRole("radiogroup", { name: "Length" }).getAttribute("aria-label")).toBe("Length");
  });

  it("waits in the recorder with the folding mark, and Stop does nothing until the wait ends", () => {
    const onStop = vi.fn();
    const meterRef = createRef<MarkHandle>();
    const pill = (busy?: boolean) => (
      <FloatingPill
        label="Navigation"
        homeLabel="Home"
        recordLabel="Record"
        moreLabel="More"
        recording={{ seconds: 3, onStop, stopLabel: "Stop recording", timerLabel: "3 seconds", busy }}
        meterRef={meterRef}
      />
    );
    // The recorder's mark is the one outside the inert navigation.
    const recorderMark = () =>
      [...document.querySelectorAll("svg[data-state]")].find((svg) => !svg.closest("[inert]"));

    const { rerender } = render(pill());
    const stop = screen.getByRole("button", { name: "Stop recording" });
    const mark = recorderMark();
    const handle = meterRef.current;
    expect(mark?.getAttribute("data-state")).toBe("meter");
    expect(stop.hasAttribute("aria-disabled")).toBe(false);
    expect(handle).not.toBeNull();

    rerender(pill(true));
    expect(recorderMark()?.getAttribute("data-state")).toBe("loading");
    expect(stop.getAttribute("aria-disabled")).toBe("true");
    expect(stop.getAttribute("aria-busy")).toBe("true");
    // No tap ring on a press that does nothing.
    expect(stop.hasAttribute("data-no-tap-ring")).toBe(true);
    // Not the disabled attribute: Stop keeps focus through a long wait.
    expect((stop as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(stop);
    expect(onStop).not.toHaveBeenCalled();
    // One mark and one button for both states, so the meter stays attached.
    expect(recorderMark()).toBe(mark);
    expect(screen.getByRole("button", { name: "Stop recording" })).toBe(stop);
    expect(meterRef.current).toBe(handle);

    rerender(pill(false));
    expect(recorderMark()?.getAttribute("data-state")).toBe("meter");
    expect(stop.hasAttribute("aria-disabled")).toBe(false);
    expect(stop.hasAttribute("data-no-tap-ring")).toBe(false);
    fireEvent.click(stop);
    expect(onStop).toHaveBeenCalledTimes(1);

    const css = readFileSync(join(__dirname, "..", "..", "components/ui/FloatingPill.module.css"), "utf8");
    expect(css).toMatch(/\.stop\[aria-disabled="true"\] \{[^}]*opacity: var\(--opacity-disabled\);/);
    // Stop fades both ways, which needs its entry animation not to hold
    // opacity once it ends: fill backwards, never both or forwards.
    const stopRule = /(?:^|\n)\.stop \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(stopRule).toMatch(/transition: opacity var\(--duration-quick\)/);
    expect(stopRule).toMatch(/animation: rec-in [^;]* backwards;/);
  });

  it("moves between tabs with the arrow keys, Home and End", () => {
    const onChange = vi.fn();
    const items = [
      { id: "words", label: "Words", count: 3, icon: "word" as const },
      { id: "stories", label: "Stories", count: 1, icon: "story" as const },
      { id: "places", label: "Places", count: 2, icon: "place" as const },
    ];
    render(<Tabs label="Home" items={items} value="words" onChange={onChange} />);
    const list = screen.getByRole("tablist");
    fireEvent.keyDown(list, { key: "ArrowRight" });
    expect(onChange).toHaveBeenLastCalledWith("stories");
    fireEvent.keyDown(list, { key: "End" });
    expect(onChange).toHaveBeenLastCalledWith("places");
    fireEvent.keyDown(list, { key: "Home" });
    expect(onChange).toHaveBeenLastCalledWith("words");
    const selected = screen.getByRole("tab", { selected: true });
    expect(selected.getAttribute("aria-controls")).toBe("tab-panel-words");
  });

  it("closes a sheet with Escape", () => {
    const onClose = vi.fn();
    render(
      <DragSheet open onClose={onClose} label="Word info">
        <p>Inside</p>
      </DragSheet>,
    );
    act(() => {
      fireEvent.keyDown(document, { key: "Escape" });
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("keeps the page inert while any sheet is open and gives focus back", () => {
    function TwoSheets() {
      const [word, setWord] = useState(false);
      const [confirm, setConfirm] = useState(false);
      return (
        <SheetHost>
          <button type="button" onClick={() => setWord(true)}>
            Open word
          </button>
          <DragSheet open={word} onClose={() => setWord(false)} label="Word">
            <button type="button" onClick={() => setConfirm(true)}>
              Empty passport
            </button>
          </DragSheet>
          <DragSheet open={confirm} onClose={() => setConfirm(false)} label="Confirm">
            <p>Sure?</p>
          </DragSheet>
        </SheetHost>
      );
    }
    const { container } = render(<TwoSheets />);
    const page = container.firstElementChild as HTMLElement;
    const opener = screen.getByRole("button", { name: "Open word" });
    opener.focus();
    fireEvent.click(opener);
    expect(page.inert).toBe(true);
    const inner = screen.getByRole("button", { name: "Empty passport" });
    inner.focus();
    fireEvent.click(inner);
    const wordLayer = screen.getByRole("dialog", { name: "Word" }).parentElement as HTMLElement;
    // The confirm is on top: the page and the word sheet under it are inert.
    expect(page.inert).toBe(true);
    expect(wordLayer.inert).toBe(true);
    act(() => {
      fireEvent.keyDown(document, { key: "Escape" });
    });
    // Escape closed only the confirm, and focus went back to its opener.
    expect(wordLayer.inert).toBe(false);
    expect(page.inert).toBe(true);
    expect(document.activeElement).toBe(inner);
    act(() => {
      fireEvent.keyDown(document, { key: "Escape" });
    });
    expect(page.inert).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  it("gives a sheet that is open from the server render focus and its place in the host", async () => {
    function OpenFromStart() {
      const [second, setSecond] = useState(false);
      return (
        <SheetHost>
          <DragSheet open onClose={() => {}} label="Word">
            <button type="button" onClick={() => setSecond(true)}>
              More
            </button>
          </DragSheet>
          <DragSheet open={second} onClose={() => setSecond(false)} label="Second">
            <p>On top</p>
          </DragSheet>
        </SheetHost>
      );
    }
    const container = document.createElement("div");
    // The server draws no sheet: the portal needs the document.
    container.innerHTML = renderToString(<OpenFromStart />);
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    document.body.appendChild(container);
    let root: Root | undefined;
    await act(async () => {
      root = hydrateRoot(container, <OpenFromStart />);
    });
    const word = screen.getByRole("dialog", { name: "Word" });
    expect(document.activeElement).toBe(word);
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    // The host holds the word sheet's layer, so it goes inert under the second.
    expect((word.parentElement as HTMLElement).inert).toBe(true);
    act(() => root?.unmount());
    container.remove();
  });

  it("steps the carousel with the arrow keys and says where it is", () => {
    const onIndexChange = vi.fn();
    render(
      <CardCarousel index={0} onIndexChange={onIndexChange} label="Your Voice cards">
        {[<p key="a">A</p>, <p key="b">B</p>, <p key="c">C</p>]}
      </CardCarousel>,
    );
    fireEvent.keyDown(screen.getByRole("group"), { key: "ArrowRight" });
    expect(onIndexChange).toHaveBeenCalledWith(1);
    expect(screen.getByText("1 of 3")).toBeTruthy();
  });

  it("lets the keyboard reach a carousel whose cards hold nothing to focus", () => {
    render(
      <CardCarousel index={0} onIndexChange={() => undefined} label="Your Voice cards" pager>
        {[<p key="a">A</p>, <p key="b">B</p>]}
      </CardCarousel>,
    );
    const group = screen.getByRole("group", { name: "Your Voice cards" });
    expect(group.tabIndex).toBe(0);
    group.focus();
    expect(document.activeElement).toBe(group);
  });
});

describe("content", () => {
  it("holds a loading value's place and names an empty one", () => {
    render(<InfoRows rows={[{ label: "Place" }, { label: "Time of year", value: "" }]} emptyValue="No dated event yet" />);
    expect(screen.getByText("Loading")).toBeTruthy();
    expect(screen.getByText("No dated event yet")).toBeTruthy();
  });

  it("says loading and failure out loud, without a spinner", () => {
    const { container } = render(
      <>
        <LoadingState label="Loading your cards" />
        <ErrorState title="Could not load" text="Check your connection." />
      </>,
    );
    expect(screen.getByRole("status").textContent).toContain("Loading your cards");
    expect(screen.getByRole("alert").textContent).toContain("Could not load");
    // The breathing mark is the loading state; it is hidden from screen readers.
    expect(container.querySelector("[role='status'] svg")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("draws a QR code with its quiet zone and one square per dark module", () => {
    const modules = [
      [true, false, true],
      [false, true, false],
      [true, true, false],
    ];
    const { container } = render(<QrCode code={{ size: 3, modules }} label="QR code" />);
    expect(container.querySelector("svg")?.getAttribute("viewBox")).toBe("0 0 11 11");
    const squares = [...container.querySelectorAll("path")].map((p) => (p.getAttribute("d")?.match(/M/g) ?? []).length);
    expect(squares.reduce((a, b) => a + b, 0)).toBe(5);
  });

  it("keeps a long link on one line, copies all of it, and sits flush inside a card", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const full = "https://rawi-captions.vercel.app/stage/c3f89372-9ad1-4d5e-a82b-97ef1afe843a";
    const shown = full.replace("https://", "");
    const { container } = render(
      <InfoRows
        flush
        rows={[
          { label: "Big screen link", value: shown, copy: full, oneLine: true },
          { label: "Source", value: "Abu Dhabi Media Office", href: "https://www.mediaoffice.abudhabi/", oneLine: true },
          { label: "Place", value: "Madinat Zayed" },
        ]}
      />,
    );
    const text = screen.getByText(shown);
    expect(text.className).toMatch(/oneLineText/);
    expect(text.getAttribute("title")).toBe(shown);
    // The value keeps its own direction, so a link stays left to right in Arabic.
    expect(text.closest("[dir]")?.getAttribute("dir")).toBe("auto");
    // A link keeps its touch area: the ellipsis box sits inside it.
    const link = screen.getByRole("link", { name: "Abu Dhabi Media Office" });
    expect(link.firstElementChild?.className).toMatch(/oneLineText/);
    // The dd carries oneLine, so the link becomes a block and the ellipsis can come.
    expect(link.closest("dd")?.className).toMatch(/oneLine/);
    // Rows without oneLine are as before.
    const plain = screen.getByText("Madinat Zayed");
    expect(plain.tagName).toBe("DD");
    expect(plain.hasAttribute("dir")).toBe(false);
    expect(container.querySelector("section")?.className).toMatch(/flush/);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Big screen link/ }));
    });
    expect(writeText).toHaveBeenCalledWith(full);

    const css = readFileSync(join(__dirname, "..", "..", "components/ui/InfoRows.module.css"), "utf8");
    const rule = (selector: string) => new RegExp(`(?:^|\\n)${selector.replace(/[.]/g, "\\.")} \\{([^}]*)\\}`).exec(css)?.[1] ?? "";
    // Overflow and the ellipsis only work on a block box.
    expect(rule(".oneLineText")).toMatch(/display: block;/);
    expect(rule(".oneLineText")).toMatch(/white-space: nowrap;/);
    expect(rule(".oneLineText")).toMatch(/overflow: hidden;/);
    expect(rule(".oneLineText")).toMatch(/text-overflow: ellipsis;/);
    expect(rule(".oneLine .link")).toMatch(/display: block;/);
    expect(rule(".flush")).toMatch(/padding-inline: 0;/);
  });

  it("keeps each row to a label and a value, with the copy button inside the value", () => {
    const { container } = render(
      <div lang="ar" dir="rtl">
        <InfoRows
          rows={[
            { label: "طريقة النطق", value: "bisht", valueLang: "en", copy: true },
            { label: "المكان", value: "ليوا" },
          ]}
        />
      </div>,
    );
    // A row of a list may hold only its dt and its dd (WCAG 1.3.1).
    const rows = [...container.querySelectorAll("dl > div")];
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect([...row.children].map((child) => child.tagName)).toEqual(["DT", "DD"]);
    }
    const button = screen.getByRole("button", { name: /طريقة النطق/ });
    const value = screen.getByText("bisht");
    expect(button.closest("dd")).toBe(value.closest("dd"));
    // The value is English in its own box; the button's name follows the page.
    expect(value.getAttribute("lang")).toBe("en");
    expect(value.getAttribute("dir")).toBe("auto");
    expect(button.closest("[lang]")?.getAttribute("lang")).toBe("ar");
    // A row without copy is as before: the value is the dd itself.
    expect(screen.getByText("ليوا").tagName).toBe("DD");
  });
});

describe("SearchRow and ListRow styles", () => {
  const cssOf = (name: string) => readFileSync(join(__dirname, "..", "..", "components/ui", name), "utf8");

  it("open the search field only for its own focus, so an icon beside it takes a tap", () => {
    const css = cssOf("SearchField.module.css");
    // An icon link in the row takes focus on press. With :focus-within the
    // icons slid away and stopped taking pointers under the finger.
    expect(css).not.toMatch(/\.row:focus-within/);
    for (const part of [".bg", ".input", ".actions"]) {
      expect(css).toContain(`.row:has(.input:focus) ${part} {`);
    }
    expect(css).toContain('[dir="rtl"] .row:has(.input:focus) .actions {');
  });

  it("let a long row title take two lines, and keep the subtitle on one", () => {
    const css = cssOf("ListRow.module.css");
    // Every block whose selector list ends with this selector, joined.
    const rule = (selector: string) =>
      [...css.matchAll(new RegExp(`(?:^|\\n)${selector.replace(/[.]/g, "\\.")} \\{([^}]*)\\}`, "g"))].map((m) => m[1]).join("\n");
    expect(rule(".title")).toMatch(/display: -webkit-box;/);
    expect(rule(".title")).toMatch(/-webkit-box-orient: vertical;/);
    expect(rule(".title")).toMatch(/-webkit-line-clamp: 2;/);
    expect(rule(".title")).not.toMatch(/white-space: nowrap/);
    expect(rule(".subtitle")).toMatch(/white-space: nowrap;/);
    expect(rule(".text")).toMatch(/padding-block: 6px;/);
  });
});
