import { act, renderHook } from "@testing-library/react";
import { renderToString } from "react-dom/server";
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

  it("renders an empty passport on the server, so the page hydrates without a mismatch", () => {
    collect(["saqr", "gahwa"], "clip");
    function Count() {
      return <p>{usePassport().words.length}</p>;
    }
    expect(renderToString(<Count />)).toBe("<p>0</p>");
  });
});
