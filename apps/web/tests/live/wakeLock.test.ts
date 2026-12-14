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
    if (fake.lateRelease) {
      fake.releasing.push(this);
      return;
    }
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
  // While true, each request waits for `answer`, first asked first answered.
  deferred = false;
  // While true, a released lock says so only at `finishReleases`.
  lateRelease = false;
  releasing: FakeSentinel[] = [];
  private readonly waiting: Array<(granted: boolean) => void> = [];

  async request(type: "screen") {
    expect(type).toBe("screen");
    this.requests += 1;
    let granted = !this.needsTap || this.inTap;
    if (this.deferred) {
      granted = await new Promise<boolean>((resolve) => this.waiting.push(resolve));
    }
    if (!granted) {
      throw new DOMException("Permission was denied", "NotAllowedError");
    }
    const sentinel = new FakeSentinel();
    this.sentinels.push(sentinel);
    return sentinel;
  }

  answer(granted = true) {
    const next = this.waiting.shift();
    if (!next) throw new Error("No request is waiting.");
    next(granted);
  }

  finishReleases() {
    for (const sentinel of this.releasing.splice(0)) sentinel.drop();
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

  it("lets go of a lock that arrives after a stop", async () => {
    fake.deferred = true;
    const { lock, states } = setup();
    lock.enable();
    lock.disable();
    fake.answer();
    await settle();
    expect(fake.sentinels[0].released).toBe(true);
    expect(lock.state).toBe("off");
    expect(states).toEqual([]);
  });

  it("keeps only the newest lock when a stop and a start come before the first one", async () => {
    fake.deferred = true;
    const { lock, states } = setup();
    lock.enable();
    lock.disable();
    lock.enable();
    expect(fake.requests).toBe(2);
    fake.answer();
    await settle();
    // The lock asked for before the stop is let go at once.
    expect(fake.sentinels[0].released).toBe(true);
    fake.answer();
    await settle();
    expect(fake.sentinels[1].released).toBe(false);
    expect(states).toEqual(["on"]);
    lock.disable();
    expect(fake.sentinels.map((sentinel) => sentinel.released)).toEqual([true, true]);
  });

  it("ignores a no that arrives for a session already stopped", async () => {
    fake.deferred = true;
    const { lock, states } = setup();
    lock.enable();
    lock.disable();
    lock.enable();
    fake.answer(false);
    await settle();
    fake.answer();
    await settle();
    expect(states).toEqual(["on"]);
    // Not waiting for a tap: the no was not for this session.
    tap();
    await settle();
    expect(fake.requests).toBe(2);
    lock.disable();
  });

  it("keeps one lock when the page coming back and a tap both ask for it", async () => {
    const { lock, states } = setup();
    lock.enable();
    await settle();
    fake.sentinels[0].drop();
    fake.deferred = true;
    document.dispatchEvent(new Event("visibilitychange"));
    tap();
    expect(fake.requests).toBe(3);
    fake.answer();
    await settle();
    fake.answer();
    await settle();
    // The second lock came while the first was held, so it is let go.
    expect(fake.sentinels.map((sentinel) => sentinel.released)).toEqual([true, false, true]);
    expect(states).toEqual(["on", "off", "on"]);
    lock.disable();
    expect(fake.sentinels.every((sentinel) => sentinel.released)).toBe(true);
  });

  it("stays on when a second ask is refused while a lock is held", async () => {
    const { lock, states } = setup();
    lock.enable();
    await settle();
    fake.sentinels[0].drop();
    fake.deferred = true;
    document.dispatchEvent(new Event("visibilitychange"));
    tap();
    fake.answer();
    await settle();
    fake.answer(false);
    await settle();
    expect(states).toEqual(["on", "off", "on"]);
    expect(lock.state).toBe("on");
    lock.disable();
  });

  it("is not thrown off by a lock it let go saying so late", async () => {
    const { lock, states } = setup();
    lock.enable();
    await settle();
    fake.lateRelease = true;
    lock.disable();
    lock.enable();
    await settle();
    expect(states).toEqual(["on", "off", "on"]);
    // The first lock says it was released only now, after the new one came.
    fake.finishReleases();
    expect(lock.state).toBe("on");
    expect(states).toEqual(["on", "off", "on"]);
    fake.lateRelease = false;
    lock.disable();
    expect(fake.sentinels[1].released).toBe(true);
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
