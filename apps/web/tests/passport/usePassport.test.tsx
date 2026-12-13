import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { collect, resetPassportCacheForTests } from "@/lib/passport/store";
import { usePassport } from "@/lib/passport/usePassport";

beforeEach(() => {
  window.localStorage.clear();
  resetPassportCacheForTests();
});

describe("usePassport", () => {
  it("shows the stored words and updates when a word is heard", () => {
    collect(["saqr"], "clip");
    const { result } = renderHook(() => usePassport());
    expect(result.current.words.map((word) => word.id)).toEqual(["saqr"]);
    act(() => {
      collect(["gahwa"], "listen");
    });
    expect(result.current.words.map((word) => word.id)).toEqual(["saqr", "gahwa"]);
  });
});
