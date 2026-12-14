import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  OWNED_CARDS_EVENT,
  OWNED_CARDS_KEY,
  type OwnedCard,
  forgetOwnedCard,
  rememberOwnedCard,
} from "@/lib/voicecard/owned";
import { cardRowIds } from "@/lib/voicecard/row";
import { newOwnerToken } from "@/lib/voicecard/token";
import { useOwnedCards } from "@/lib/voicecard/useOwnedCards";

// The card row on the card page: which cards stand beside the open one,
// and how the page hears that this phone's list changed.

const card = (n: number): OwnedCard => ({
  id: `0b6f3a2e-1c4d-4e5f-8a9b-${String(n).padStart(12, "0")}`,
  ownerToken: newOwnerToken(),
  speakerName: `Speaker ${n}`,
  createdAt: "2026-12-14T10:00:00.000Z",
});

afterEach(() => {
  window.localStorage.clear();
});

describe("the card row", () => {
  it("puts a card made on this phone among this phone's cards, newest first", () => {
    const [a, b, c] = [card(1), card(2), card(3)];
    expect(cardRowIds(b.id, [c, b, a])).toEqual([c.id, b.id, a.id]);
  });

  it("shows any other card on its own", () => {
    const [a, b] = [card(1), card(2)];
    expect(cardRowIds("example-heritage-2", [b, a])).toEqual(["example-heritage-2"]);
    expect(cardRowIds(a.id, [])).toEqual([a.id]);
  });
});

describe("this phone's cards on a screen", () => {
  it("tells this page when the list changes, since the storage event reaches only other tabs", () => {
    const heard = vi.fn();
    window.addEventListener(OWNED_CARDS_EVENT, heard);
    try {
      rememberOwnedCard(window.localStorage, card(1));
      forgetOwnedCard(window.localStorage, card(1).id);
      expect(heard).toHaveBeenCalledTimes(2);
    } finally {
      window.removeEventListener(OWNED_CARDS_EVENT, heard);
    }
  });

  it("gives the same list until it changes, then the new one", () => {
    const [a, b] = [card(1), card(2)];
    rememberOwnedCard(window.localStorage, a);
    const { result, rerender } = renderHook(() => useOwnedCards());
    const first = result.current;
    expect(first.map((owned) => owned.id)).toEqual([a.id]);
    rerender();
    expect(result.current).toBe(first);
    act(() => {
      rememberOwnedCard(window.localStorage, b);
    });
    expect(result.current.map((owned) => owned.id)).toEqual([b.id, a.id]);
    act(() => {
      window.localStorage.setItem(OWNED_CARDS_KEY, "[]");
      window.dispatchEvent(new StorageEvent("storage", { key: OWNED_CARDS_KEY }));
    });
    expect(result.current).toEqual([]);
  });
});
