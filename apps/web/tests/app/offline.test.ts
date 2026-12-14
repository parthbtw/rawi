import { describe, expect, it } from "vitest";
import { loadedBuildFiles } from "@/lib/app/offline";

describe("keeping a screen for offline use", () => {
  it("lists this site's build files once each, as the page asked for them", () => {
    const origin = "https://rawi.example";
    const entries = [
      { name: `${origin}/_next/static/chunks/app.js` },
      { name: `${origin}/_next/static/chunks/app.js#again` },
      { name: `${origin}/_next/static/chunks/page.js?dpl=abc` },
      { name: `${origin}/_next/static/css/main.css` },
      { name: `${origin}/_next/static/media/albert.woff2` },
      { name: `${origin}/_next/image?url=x` },
      { name: `${origin}/story/heritage-2` },
      { name: "https://cdn.example/_next/static/chunks/other.js" },
      { name: "https://blob.example/samples/heritage-2.wav" },
      { name: "not an address" },
    ];
    expect(loadedBuildFiles(entries, origin)).toEqual([
      `${origin}/_next/static/chunks/app.js`,
      `${origin}/_next/static/chunks/page.js?dpl=abc`,
      `${origin}/_next/static/css/main.css`,
      `${origin}/_next/static/media/albert.woff2`,
    ]);
  });
});
