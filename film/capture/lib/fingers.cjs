// A finger on one page: taps, drags and typing sent as real touch and key
// events through the page's own debugging session, each logged with its
// time and place. Several windows each get their own finger.
const { sleep } = require("./phone.cjs");

function fingers({ page, cdp, mark }) {
  const touch = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });
  const point = (x, y) => [{ x, y, radiusX: 8, radiusY: 8, force: 0.5 }];

  // A finger tap: down, a short hold, up.
  async function tapAt(x, y, what, hold = 90) {
    mark("tap", { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, what, hold_ms: hold });
    await touch("touchStart", point(x, y));
    await sleep(hold);
    await touch("touchEnd", []);
  }

  async function tap(locator, what, hold = 90) {
    const box = await locator.first().boundingBox();
    if (!box) throw new Error(`nothing to tap for ${what}`);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await tapAt(x, y, what, hold);
    return { x, y };
  }

  // A finger drag along a straight line, eased, with a move about every
  // 60th of a second. It always lasts `ms`.
  async function drag(from, to, ms, what, { ease = true, holdEnd = 0 } = {}) {
    mark("drag", { from, to, ms, what, eased: ease });
    await touch("touchStart", point(from.x, from.y));
    const t0 = Date.now();
    let moves = 0;
    for (;;) {
      const u = Math.min(1, (Date.now() - t0) / ms);
      const e = ease ? 0.5 - Math.cos(Math.PI * u) / 2 : u;
      const sent = Date.now();
      await touch("touchMove", point(from.x + (to.x - from.x) * e, from.y + (to.y - from.y) * e));
      moves += 1;
      if (u >= 1) break;
      const wait = 16 - (Date.now() - sent);
      if (wait > 0) await sleep(wait);
    }
    if (holdEnd) await sleep(holdEnd);
    await touch("touchEnd", []);
    mark("drag_end", { what, moves });
  }

  // A finger moves the page up by about `distance` CSS pixels.
  async function scrollUp(distance, what, { x = 205, from = 690, ms = null } = {}) {
    await drag({ x, y: from }, { x: x + 3, y: from - distance }, ms ?? Math.round(700 + Math.abs(distance) * 2.2), what);
  }

  // Finger scrolls until the middle of `locator` sits near `wantedY`. The
  // browser keeps the first 16 px of a drag for itself.
  // x: where the finger goes down. A list that scrolls inside itself keeps
  // a drag that starts on it, so the page is moved from beside it.
  async function bring(locator, wantedY, what, { step = 430, x = 205 } = {}) {
    for (let i = 0; i < 6; i += 1) {
      const box = await locator.first().boundingBox();
      if (!box) throw new Error(`nothing to scroll to for ${what}`);
      const left = box.y + box.height / 2 - wantedY;
      if (Math.abs(left) < 24) break;
      const part = Math.sign(left) * Math.min(Math.abs(left) + 16, step);
      const from = part > 0 ? 690 : 300;
      await scrollUp(part, what, { from, x });
      await sleep(350);
      const now = await locator.first().boundingBox();
      if (now && Math.abs(now.y - box.y) < 4) break; // the end of the page
    }
    const box = await locator.first().boundingBox();
    return box ? box.y + box.height / 2 : null;
  }

  // Typing into the field that has the focus, one key at a time.
  async function type(text, what, delay = 85) {
    mark("type", { text, what, ms_per_key: delay });
    await page.keyboard.type(text, { delay });
    mark("type_end", { what });
  }

  return { tapAt, tap, drag, scrollUp, bring, type };
}

module.exports = { fingers };
