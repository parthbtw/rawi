import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ScreenWakeLock, type WakeLockState } from "@/lib/live/wakeLock";

type Listener = () => void;

class FakeSentinel {
  released = false;
  private readonly listeners: Listener[] = [];

  addEventListener(_type: "release", listener: Listener) {
    this.listeners.push(listener);
  }

  async release() {
    this.drop();
  }

  // The browser takes the lock back.
  drop() {
    if (this.released) return;
    this.released = true;
    for (const listener of this.listeners) listener();
  }
}

// A browser whose wake lock says no until a tap, as Safari did when the page
// came back from the Home Screen (WebKit bug 255363).
class FakeWakeLock {
  requests = 0;
  sentinels: FakeSentinel[] = [];
  needsTap = false;
  inTap = false;

  async request(type: "screen") {
    expect(type).toBe("screen");
    this.requests += 1;
    if (this.needsTap && !this.inTap) {
      throw new DOMException("Permission was denied", "NotAllowedError");
    }
    const sentinel = new FakeSentinel();
    this.sentinels.push(sentinel);
    return sentinel;
  }
}

let fake: FakeWakeLock;

function setup() {
  const states: WakeLockState[] = [];
  const lock = new ScreenWakeLock((state) => states.push(state));
  return { lock, states };
}

async function settle() {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

function tap(type = "pointerup") {
  fake.inTap = true;
  document.dispatchEvent(new Event(type));
  fake.inTap = false;
}

beforeEach(() => {
  fake = new FakeWakeLock();
  Object.defineProperty(navigator, "wakeLock", { configurable: true, value: fake });
});

afterEach(() => {
  Reflect.deleteProperty(navigator, "wakeLock");
});

describe("ScreenWakeLock", () => {
  it("keeps the screen on while enabled and lets it go when disabled", async () => {
    const { lock, states } = setup();
    lock.enable();
    await settle();
    expect(states).toEqual(["on"]);
    lock.disable();
    expect(fake.sentinels[0].released).toBe(true);
    expect(states).toEqual(["on", "off"]);
  });

  it("asks again at the next tap after the browser said no", async () => {
    fake.needsTap = true;
    const { lock, states } = setup();
    lock.enable();
    await settle();
    expect(states).toEqual(["refused"]);
    tap();
    await settle();
    expect(states).toEqual(["refused", "on"]);
    // One tap is enough; later taps do not ask again.
    tap("click");
    await settle();
    expect(fake.requests).toBe(2);
    lock.disable();
  });

  it("keeps waiting for a tap while the browser still says no", async () => {
    fake.needsTap = true;
    const { lock, states } = setup();
    lock.enable();
    await settle();
    // A key press counts too; this browser wants a pointer.
    document.dispatchEvent(new Event("keydown"));
    await settle();
    expect(states).toEqual(["refused"]);
    tap();
    await settle();
    expect(states.at(-1)).toBe("on");
    expect(fake.requests).toBe(3);
    lock.disable();
  });

  it("takes the lock back at a tap after the system dropped it from a page in view", async () => {
    const { lock, states } = setup();
    lock.enable();
    await settle();
    fake.sentinels[0].drop();
    expect(states).toEqual(["on", "off"]);
    tap();
    await settle();
    expect(states).toEqual(["on", "off", "on"]);
    lock.disable();
  });

  it("stops waiting for a tap once disabled", async () => {
    fake.needsTap = true;
    const { lock } = setup();
    lock.enable();
    await settle();
    lock.disable();
    tap();
    await settle();
    expect(fake.requests).toBe(1);
  });

  it("says so when the browser has no wake lock", async () => {
    Reflect.deleteProperty(navigator, "wakeLock");
    const { lock, states } = setup();
    lock.enable();
    await settle();
    expect(states).toEqual(["unsupported"]);
    lock.disable();
  });
});
