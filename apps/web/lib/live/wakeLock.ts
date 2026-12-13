// Keeps the screen on while Rawi listens, with the Screen Wake Lock API
// (Safari 16.4 and later; on iPhone, also in a web app added to the Home
// Screen from iOS 18.4). The browser drops the lock whenever the page is
// hidden, so it is asked for again each time the page comes back.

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

function api(): WakeLockApi | null {
  if (typeof navigator === "undefined") return null;
  const wakeLock = (navigator as unknown as { wakeLock?: WakeLockApi }).wakeLock;
  return wakeLock && typeof wakeLock.request === "function" ? wakeLock : null;
}

export class ScreenWakeLock {
  private sentinel: Sentinel | null = null;
  private wanted = false;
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

  private async request(): Promise<void> {
    const wakeLock = api();
    if (wakeLock === null) {
      this.set("unsupported");
      return;
    }
    if (typeof document !== "undefined" && document.visibilityState !== "visible") return;
    try {
      const sentinel = await wakeLock.request("screen");
      if (!this.wanted) {
        void sentinel.release().catch(() => {});
        return;
      }
      this.sentinel = sentinel;
      sentinel.addEventListener("release", () => {
        if (this.sentinel === sentinel) this.sentinel = null;
        // Hidden pages lose the lock; it comes back with the page.
        if (this.wanted) this.set("off");
      });
      this.set("on");
    } catch {
      this.set("refused");
    }
  }
}
