// Keeps the screen on while Rawi listens, with the Screen Wake Lock API
// (Safari 16.4 and later; on iPhone, also in a web app added to the Home
// Screen from iOS 18.4). The browser drops the lock whenever the page is
// hidden, so it is asked for again each time the page comes back.
//
// Safari has wanted a tap to grant the lock: asked for when the page came
// back from the Home Screen, it said no (WebKit bug 255363). So a refused
// lock is asked for again at the next tap or key press on the page.

export type WakeLockState =
  | "off"
  // The screen stays on.
  | "on"
  // This browser cannot keep the screen on. The page should say so.
  | "unsupported"
  // The browser said no, for example in low power mode.
  | "refused";

type Sentinel = {
  released: boolean;
  release(): Promise<void>;
  addEventListener(type: "release", listener: () => void): void;
};

type WakeLockApi = { request(type: "screen"): Promise<Sentinel> };

// Events that count as the person using the page, so a browser that wants
// a tap for the lock grants it inside them.
const TAP_EVENTS = ["pointerup", "click", "keydown"] as const;

function api(): WakeLockApi | null {
  if (typeof navigator === "undefined") return null;
  const wakeLock = (navigator as unknown as { wakeLock?: WakeLockApi }).wakeLock;
  return wakeLock && typeof wakeLock.request === "function" ? wakeLock : null;
}

export class ScreenWakeLock {
  private sentinel: Sentinel | null = null;
  private wanted = false;
  // Counts the stops. A lock asked for before the last stop arrives too
  // late for the session it was asked for.
  private cycle = 0;
  private waitingForTap = false;
  private current: WakeLockState = "off";
  private readonly onChange: (state: WakeLockState) => void;

  constructor(onChange: (state: WakeLockState) => void) {
    this.onChange = onChange;
  }

  get state(): WakeLockState {
    return this.current;
  }

  enable(): void {
    if (this.wanted) return;
    this.wanted = true;
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.onVisibility);
    }
    void this.request();
  }

  disable(): void {
    this.wanted = false;
    this.cycle += 1;
    this.stopWaitingForTap();
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.onVisibility);
    }
    const sentinel = this.sentinel;
    this.sentinel = null;
    if (sentinel && !sentinel.released) void sentinel.release().catch(() => {});
    this.set("off");
  }

  private set(state: WakeLockState): void {
    if (state === this.current) return;
    this.current = state;
    this.onChange(state);
  }

  private readonly onVisibility = () => {
    if (this.wanted && document.visibilityState === "visible" && this.sentinel === null) {
      void this.request();
    }
  };

  private readonly onTap = () => {
    this.stopWaitingForTap();
    if (this.wanted && this.sentinel === null) void this.request();
  };

  private waitForTap(): void {
    if (this.waitingForTap || typeof document === "undefined") return;
    this.waitingForTap = true;
    for (const type of TAP_EVENTS) {
      document.addEventListener(type, this.onTap, { capture: true, passive: true });
    }
  }

  private stopWaitingForTap(): void {
    if (!this.waitingForTap) return;
    this.waitingForTap = false;
    for (const type of TAP_EVENTS) {
      document.removeEventListener(type, this.onTap, { capture: true });
    }
  }

  private async request(): Promise<void> {
    const wakeLock = api();
    if (wakeLock === null) {
      this.set("unsupported");
      return;
    }
    if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
    const cycle = this.cycle;
    try {
      const sentinel = await wakeLock.request("screen");
      // A lock that arrives after a stop, even one followed by a new start,
      // or while another lock is held already, is let go at once. Only the
      // lock kept here is let go by disable().
      if (cycle !== this.cycle || this.sentinel !== null) {
        void sentinel.release().catch(() => {});
        return;
      }
      this.sentinel = sentinel;
      sentinel.addEventListener("release", () => {
        // A lock let go by disable() is no longer the one kept here.
        if (this.sentinel !== sentinel) return;
        this.sentinel = null;
        this.set("off");
        // Hidden pages lose the lock; it comes back with the page. A lock
        // the system took back from a page in view comes back at a tap.
        if (typeof document !== "undefined" && document.visibilityState === "visible") {
          this.waitForTap();
        }
      });
      this.set("on");
    } catch {
      // A no for an earlier session, or while a lock is held, changes nothing.
      if (cycle !== this.cycle || this.sentinel !== null) return;
      this.set("refused");
      // Low power mode says no until it is turned off; a browser that
      // wanted a tap says yes inside one. Either way, ask at the next tap.
      this.waitForTap();
    }
  }
}
