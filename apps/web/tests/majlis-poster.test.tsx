import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { JoinCard } from "@/app/majlis/_components/JoinCard";
import { PosterRoom } from "@/app/majlis/_components/PosterRoom";
import { PosterSheet } from "@/app/majlis/_components/PosterSheet";
import { metadata as posterMetadata } from "@/app/majlis/host/[roomId]/poster/page";
import { LANG_STORAGE_KEY, LanguageProvider } from "@/i18n/LanguageProvider";
import { ar } from "@/i18n/strings.ar";
import { en } from "@/i18n/strings.en";
import { MajlisApiError } from "@/lib/majlis/client";
import { saveHostRoom } from "@/lib/majlis/device";
import { hostPath, joinUrl, shortJoinAddress } from "@/lib/majlis/joinLink";
import {
  codeEndsAt,
  formatCodeEnd,
  inInstalledApp,
  POSTER_TITLE_MAX,
  posterPath,
  posterTitle,
  spacedCode,
} from "@/lib/majlis/poster";
import type { HostViewResponse, MajlisHostRoom } from "@/lib/majlis/types";

const ROOM_ID = "0b6f8f0e-8a8e-4d0c-9d43-1f0a2b3c4d5e";
const ADDRESS = "rawi-captions.vercel.app/majlis/join";
const URL = `https://${ADDRESS}/123456`;
const UNTIL = { en: "Friday, 18 December at 9:30 PM", ar: "الجمعة، 18 ديسمبر في 9:30 م" };

function hostRoom(overrides: Partial<MajlisHostRoom> = {}): MajlisHostRoom {
  const started = Date.now() - 60 * 60 * 1000;
  return {
    id: ROOM_ID,
    code: "123456",
    topic: `majlis:${ROOM_ID}`,
    title: "Evening Majlis",
    status: "open",
    created_at: new Date(started).toISOString(),
    expires_at: new Date(started + 24 * 60 * 60 * 1000).toISOString(),
    saved: false,
    line_count: 0,
    phones: 0,
    langs: [],
    code_expires_at: new Date(started + 24 * 60 * 60 * 1000).toISOString(),
    cap_micro_usd: 500_000,
    spent_micro_usd: 0,
    question_count: 0,
    ...overrides,
  };
}

function keepHostRoom(): void {
  saveHostRoom({
    roomId: ROOM_ID,
    token: "host-token",
    code: "123456",
    title: "Evening Majlis",
    nextSeq: 0,
    stageLang: "en",
    createdAt: new Date().toISOString(),
  });
}

function fakeApi(answer: MajlisHostRoom | Error) {
  return {
    hostView: vi.fn(async (): Promise<HostViewResponse> => {
      if (answer instanceof Error) throw answer;
      return { room: answer, questions: [] };
    }),
  };
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  const root = document.documentElement;
  root.removeAttribute("lang");
  root.removeAttribute("dir");
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete (window.navigator as Navigator & { standalone?: boolean }).standalone;
});

/** The page as the app installed on the home screen shows it. */
function asInstalledApp() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(display-mode: standalone)",
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
}

describe("Majlis poster helpers", () => {
  it("opens the poster from the host page's own address", () => {
    expect(posterPath(ROOM_ID)).toBe(`${hostPath(ROOM_ID)}/poster`);
    expect(posterPath("a b")).toBe("/majlis/host/a%20b/poster");
  });

  it("keeps the poster's title to one tidy line", () => {
    expect(posterTitle(null)).toBe("");
    expect(posterTitle("   ")).toBe("");
    expect(posterTitle("  Poetry \n  night ")).toBe("Poetry night");
    expect(posterTitle("أمسية   شعرية")).toBe("أمسية شعرية");
    const long = "ب".repeat(POSTER_TITLE_MAX + 20);
    expect(Array.from(posterTitle(long))).toHaveLength(POSTER_TITLE_MAX);
  });

  it("knows when the code stops, and that a code already freed is gone", () => {
    const now = new Date("2026-12-18T10:00:00Z");
    const room = { code: "123456", code_expires_at: "2026-12-18T17:30:00Z" };
    expect(codeEndsAt(room, now)?.toISOString()).toBe("2026-12-18T17:30:00.000Z");
    expect(codeEndsAt({ ...room, code: null }, now)).toBeNull();
    expect(codeEndsAt({ ...room, code_expires_at: "2026-12-18T09:59:59Z" }, now)).toBeNull();
    expect(codeEndsAt({ ...room, code_expires_at: "not a time" }, now)).toBeNull();
  });

  it("writes the day and time the code stops in English and Arabic", () => {
    const end = new Date("2026-12-18T17:30:00Z");
    const english = formatCodeEnd(end, "en", "Asia/Dubai");
    expect(english).toContain("Friday");
    expect(english).toContain("18 December");
    expect(english).toContain("9:30");
    const arabic = formatCodeEnd(end, "ar", "Asia/Dubai");
    expect(arabic).toContain("الجمعة");
    expect(arabic).toContain("ديسمبر");
    // Western digits, as everywhere in Rawi's Arabic.
    expect(arabic).toContain("18");
    expect(arabic).toContain("9:30");
    expect(spacedCode("123456")).toBe("123 456");
  });

  it("knows when it runs as the app installed on the home screen", () => {
    expect(inInstalledApp()).toBe(false);
    asInstalledApp();
    expect(inInstalledApp()).toBe(true);
    vi.unstubAllGlobals();
    // An iPhone's home screen app also says so in its own way.
    Object.defineProperty(window.navigator, "standalone", { value: true, configurable: true });
    expect(inInstalledApp()).toBe(true);
  });

  it("keeps the poster page out of search results", () => {
    expect(posterMetadata.robots).toEqual({ index: false, follow: false });
  });

  it("asks for the same paper and margins as the Voice card print page", () => {
    // Once a visit has opened both pages, both @page rules stay in the
    // document and the later one wins, so a difference would change how
    // the other page prints.
    const pageRule = (file: string) => {
      const css = readFileSync(join(__dirname, "..", file), "utf8");
      const rules = css.match(/@page\s*\{[^}]*\}/g) ?? [];
      expect(rules).toHaveLength(1);
      return (rules[0] ?? "").replace(/\s+/g, " ");
    };
    const poster = pageRule("app/majlis/_components/Poster.module.css");
    expect(poster).toBe(pageRule("app/cards/print/PrintCards.module.css"));
    expect(poster).toContain("size: A4;");
  });
});

describe("Majlis poster sheet", () => {
  it("carries the title, the scan line, the QR code and the code in English and Arabic", () => {
    render(
      <PosterSheet title="Poetry night" code="123456" url={URL} address={ADDRESS} until={UNTIL} label="The poster" />,
    );
    const sheet = screen.getByRole("region", { name: "The poster" });
    // The same sheet from a phone in either language.
    expect(sheet.getAttribute("dir")).toBe("ltr");
    expect(within(sheet).getByText("Poetry night").getAttribute("dir")).toBe("auto");

    const scanEn = within(sheet).getByText(en.majlis.posterScan);
    expect(scanEn.getAttribute("lang")).toBe("en");
    const scanAr = within(sheet).getByText(ar.majlis.posterScan);
    expect(scanAr.getAttribute("lang")).toBe("ar");
    expect(scanAr.getAttribute("dir")).toBe("rtl");
    expect(en.majlis.posterScan).toBe("Scan to read along in your language");

    expect(within(sheet).getByRole("img", { name: URL }).tagName.toLowerCase()).toBe("svg");
    const digits = within(sheet).getByText("123 456");
    expect(digits.getAttribute("dir")).toBe("ltr");
    expect(within(sheet).getByText(en.majlis.code)).toBeTruthy();
    expect(within(sheet).getByText(ar.majlis.code)).toBeTruthy();

    // For people who cannot scan: the address in both languages, left to
    // right inside the Arabic line.
    const addresses = Array.from(sheet.querySelectorAll("bdi"));
    expect(addresses).toHaveLength(2);
    for (const bdi of addresses) {
      expect(bdi.getAttribute("dir")).toBe("ltr");
      expect(bdi.textContent).toBe(ADDRESS);
    }
    expect(addresses[1].closest("p")?.getAttribute("lang")).toBe("ar");

    expect(within(sheet).getByText(en.majlis.posterHow)).toBeTruthy();
    expect(within(sheet).getByText(ar.majlis.posterHow)).toBeTruthy();
    expect(within(sheet).getByText(`This code works until ${UNTIL.en}.`)).toBeTruthy();
    expect(within(sheet).getByText(ar.majlis.posterUntil.replace("{time}", UNTIL.ar))).toBeTruthy();
    expect(within(sheet).getByText(en.app.name)).toBeTruthy();
    expect(within(sheet).getByText(ar.app.name)).toBeTruthy();
  });

  it("has no title line when the host typed none", () => {
    render(<PosterSheet title="" code="654321" url={URL} address={ADDRESS} until={UNTIL} label="The poster" />);
    const sheet = screen.getByRole("region", { name: "The poster" });
    // The title is the only line directly on the sheet.
    expect(sheet.querySelector(":scope > p")).toBeNull();
    expect(within(sheet).getByText(en.majlis.posterScan)).toBeTruthy();
    expect(within(sheet).getByText("654 321")).toBeTruthy();
  });
});

describe("Majlis poster page", () => {
  it("starts from the room's name, prints what the host types and says until when the code works", async () => {
    keepHostRoom();
    const room = hostRoom();
    const api = fakeApi(room);
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    render(<PosterRoom roomId={ROOM_ID} api={api} />);

    expect(await screen.findByRole("heading", { level: 1, name: en.majlis.printPoster })).toBeTruthy();
    expect(api.hostView).toHaveBeenCalledWith(ROOM_ID, "host-token");
    const sheet = screen.getByRole("region", { name: en.majlis.posterSheet });
    const field = screen.getByLabelText(en.majlis.posterTitleLabel) as HTMLInputElement;
    expect(field.value).toBe("Evening Majlis");
    expect(within(sheet).getByText("Evening Majlis")).toBeTruthy();

    fireEvent.change(field, { target: { value: "  Poetry   night " } });
    expect(within(sheet).getByText("Poetry night")).toBeTruthy();
    expect(within(sheet).queryByText("Evening Majlis")).toBeNull();
    fireEvent.change(field, { target: { value: "" } });
    expect(sheet.querySelector(":scope > p")).toBeNull();

    // The QR code joins this room from this page's own address.
    const url = joinUrl(window.location.origin, "123456");
    expect(within(sheet).getByRole("img", { name: url })).toBeTruthy();
    expect(within(sheet).getAllByText(shortJoinAddress(window.location.origin))).toHaveLength(2);

    const end = new Date(room.code_expires_at);
    expect(screen.getByText(en.majlis.codeEndsAt.replace("{time}", formatCodeEnd(end, "en")))).toBeTruthy();
    expect(within(sheet).getByText(`This code works until ${formatCodeEnd(end, "en")}.`)).toBeTruthy();
    expect(screen.getByRole("link", { name: en.common.back }).getAttribute("href")).toBe(hostPath(ROOM_ID));

    fireEvent.click(screen.getByRole("button", { name: en.majlis.posterPrint }));
    expect(print).toHaveBeenCalledTimes(1);
  });

  it("works in Arabic, with the sheet still in both languages", async () => {
    window.localStorage.setItem(LANG_STORAGE_KEY, "ar");
    keepHostRoom();
    render(
      <LanguageProvider>
        <PosterRoom roomId={ROOM_ID} api={fakeApi(hostRoom({ title: null }))} />
      </LanguageProvider>,
    );
    expect(await screen.findByRole("heading", { level: 1, name: ar.majlis.printPoster })).toBeTruthy();
    expect(document.documentElement.dir).toBe("rtl");
    expect(screen.getByText(ar.majlis.posterIntro)).toBeTruthy();
    expect((screen.getByLabelText(ar.majlis.posterTitleLabel) as HTMLInputElement).value).toBe("");
    expect(screen.getByRole("button", { name: ar.majlis.posterPrint })).toBeTruthy();
    const sheet = screen.getByRole("region", { name: ar.majlis.posterSheet });
    expect(sheet.getAttribute("dir")).toBe("ltr");
    expect(within(sheet).getByText(en.majlis.posterScan)).toBeTruthy();
    expect(within(sheet).getByText(ar.majlis.posterScan)).toBeTruthy();
  });

  it("says the room has ended, so the host opens it again before the gathering", async () => {
    keepHostRoom();
    render(<PosterRoom roomId={ROOM_ID} api={fakeApi(hostRoom({ status: "ended" }))} />);
    expect(await screen.findByText(en.majlis.posterEnded)).toBeTruthy();
    expect(screen.getByRole("region", { name: en.majlis.posterSheet })).toBeTruthy();
  });

  it("prints nothing once the code is gone", async () => {
    keepHostRoom();
    render(<PosterRoom roomId={ROOM_ID} api={fakeApi(hostRoom({ code: null }))} />);
    expect(await screen.findByText(en.majlis.posterCodeGone)).toBeTruthy();
    expect(screen.queryByRole("button", { name: en.majlis.posterPrint })).toBeNull();
    expect(screen.queryByRole("region", { name: en.majlis.posterSheet })).toBeNull();
    expect(screen.getByRole("link", { name: en.majlis.start }).getAttribute("href")).toBe("/majlis/new");
  });

  it("prints nothing for a code that ran out but is not freed yet", async () => {
    keepHostRoom();
    const past = new Date(Date.now() - 60 * 1000).toISOString();
    render(<PosterRoom roomId={ROOM_ID} api={fakeApi(hostRoom({ code_expires_at: past }))} />);
    expect(await screen.findByText(en.majlis.posterCodeGone)).toBeTruthy();
  });

  it("is of no use on another device, like the host page", async () => {
    const api = fakeApi(hostRoom());
    render(<PosterRoom roomId={ROOM_ID} api={api} />);
    expect(await screen.findByText(en.majlis.noHostTitle)).toBeTruthy();
    expect(api.hostView).not.toHaveBeenCalled();
  });

  it("says so when the server refuses the host's key, or the room is gone", async () => {
    keepHostRoom();
    render(
      <PosterRoom roomId={ROOM_ID} api={fakeApi(new MajlisApiError("Not this room's host.", 403, "forbidden"))} />,
    );
    expect(await screen.findByText(en.majlis.noHostTitle)).toBeTruthy();
    cleanup();

    render(<PosterRoom roomId={ROOM_ID} api={fakeApi(new MajlisApiError("No such room.", 404, "room_not_found"))} />);
    expect(await screen.findByText(en.majlis.roomGone)).toBeTruthy();
  });

  it("offers to try again when the room cannot be read", async () => {
    keepHostRoom();
    const room = hostRoom();
    let calls = 0;
    const api = {
      hostView: vi.fn(async (): Promise<HostViewResponse> => {
        calls += 1;
        if (calls === 1) throw new MajlisApiError("Rawi could not be reached.", 0, "network");
        return { room, questions: [] };
      }),
    };
    render(<PosterRoom roomId={ROOM_ID} api={api} />);
    const retry = await screen.findByRole("button", { name: en.common.tryAgain });
    await act(async () => {
      fireEvent.click(retry);
    });
    await waitFor(() => expect(screen.getByRole("region", { name: en.majlis.posterSheet })).toBeTruthy());
    expect(api.hostView).toHaveBeenCalledTimes(2);
  });
});

describe("Majlis invite card, poster", () => {
  it("links to the poster and says until when the code works", () => {
    const expires = "2026-12-18T17:30:00.000Z";
    render(<JoinCard code="123456" codeExpiresAt={expires} roomId={ROOM_ID} stageLang="en" />);
    const link = screen.getByRole("link", { name: en.majlis.printPoster });
    expect(link.getAttribute("href")).toBe(posterPath(ROOM_ID));
    // A tab of its own, like the big screen, so the host's microphone or
    // clip keeps running while the poster prints.
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener");
    expect(
      screen.getByText(en.majlis.codeEndsAt.replace("{time}", formatCodeEnd(new Date(expires), "en"))),
    ).toBeTruthy();
  });

  it("keeps the poster in the same tab in the installed app, where a new tab could not read the host's key", () => {
    asInstalledApp();
    render(<JoinCard code="123456" codeExpiresAt={null} roomId={ROOM_ID} stageLang="en" />);
    const link = screen.getByRole("link", { name: en.majlis.printPoster });
    expect(link.getAttribute("href")).toBe(posterPath(ROOM_ID));
    expect(link.getAttribute("target")).toBeNull();
    expect(link.getAttribute("rel")).toBeNull();
  });

  it("says it in Arabic too", () => {
    window.localStorage.setItem(LANG_STORAGE_KEY, "ar");
    const expires = "2026-12-18T17:30:00.000Z";
    render(
      <LanguageProvider>
        <JoinCard code="123456" codeExpiresAt={expires} roomId={ROOM_ID} stageLang="en" />
      </LanguageProvider>,
    );
    expect(screen.getByRole("link", { name: ar.majlis.printPoster })).toBeTruthy();
    expect(
      screen.getByText(ar.majlis.codeEndsAt.replace("{time}", formatCodeEnd(new Date(expires), "ar"))),
    ).toBeTruthy();
  });

  it("offers no poster without a code", () => {
    render(<JoinCard code={null} codeExpiresAt={null} roomId={ROOM_ID} stageLang="en" />);
    expect(screen.queryByRole("link", { name: en.majlis.printPoster })).toBeNull();
  });
});
