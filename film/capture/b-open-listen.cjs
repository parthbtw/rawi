// Group B: a finger taps Start listening and Listen opens. The speech
// service is not reached: its calls are left unanswered, so Listen shows
// its own waking state. No caption appears.
//   node b-open-listen.cjs <out dir> <scale> [welcome|home]
const { runTake } = require("./lib/take.cjs");
const [OUT, SCALE = "3", ONLY] = process.argv.slice(2);
const scale = Number(SCALE);
const takes = {
  welcome: {
    shows: "Welcome, a finger taps Start listening, Listen opens and shows that the speech model is waking. No caption.",
    start: "/",
    target: (page) => page.getByRole("link", { name: "Start listening" }),
    what: "Start listening (Welcome)",
  },
  home: {
    shows: "Home, a finger taps the Listen tile, Listen opens and shows that the speech model is waking. No caption.",
    start: "/home",
    target: (page) => page.locator('a[href="/listen"]'),
    what: "Listen tile (Home)",
  },
};
(async () => {
  for (const [name, take] of Object.entries(takes)) {
    if (ONLY && ONLY !== name) continue;
    const id = `b-${name}-to-listen-en-${scale}x`;
    const result = await runTake({
      id,
      outDir: OUT,
      scale,
      speech: "hang",
      shows: take.shows,
      setup: async (ctx) => {
        await ctx.goto(take.start, { waitUntil: "load" });
        await ctx.sleep(1500);
      },
      action: async (ctx) => {
        await ctx.sleep(1200);
        await ctx.tap(take.target(ctx.page), take.what);
        await ctx.page.waitForURL(/\/listen$/, { timeout: 20_000 });
        await ctx.sleep(4200);
      },
    });
    console.log(id, JSON.stringify({ frames: result.frames, seconds: result.seconds, new_fps: result.measured_new_frames_per_second, best: result.measured_new_frames_per_second_best, mse: result.display_matches_page_mse, events: result.events.map((e) => `${e.t} ${e.type}${e.what ? " " + e.what : ""}${e.to ? " " + e.to : ""}${e.value ? " " + e.value : ""}`) }));
  }
})().catch((error) => {
  console.error("FAILED", error);
  process.exit(1);
});
