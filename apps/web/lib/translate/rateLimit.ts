// A fixed window counter kept in this server's memory.
//
// On Vercel the route can run on more than one server at a time, and those
// servers do not share memory. Each one enforces these limits on the
// requests it sees. The translate route's spending cap for the day is
// counted in the database (lib/translate/dayBudget.ts), so it holds across
// all of them, and the spend limit on the OpenAI key stays the last line.

export type LimitResult =
  | { allowed: true }
  | { allowed: false; retryAfterSeconds: number };

type Window = { startedAt: number; count: number };

export class FixedWindowLimiter {
  private readonly windows = new Map<string, Window>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly maxKeys = 10_000,
  ) {}

  // Says whether one more request fits, without counting it. With an
  // amount, whether that much more fits (such as characters of text).
  peek(key: string, now: number, amount = 1): LimitResult {
    const window = this.windows.get(key);
    if (!window || now - window.startedAt >= this.windowMs) {
      return { allowed: true };
    }
    if (window.count + amount <= this.limit) return { allowed: true };
    return {
      allowed: false,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((window.startedAt + this.windowMs - now) / 1000),
      ),
    };
  }

  // Counts one request, or the amount given.
  hit(key: string, now: number, amount = 1): void {
    const window = this.windows.get(key);
    if (!window || now - window.startedAt >= this.windowMs) {
      if (this.windows.size >= this.maxKeys) this.prune(now);
      this.windows.set(key, { startedAt: now, count: amount });
      return;
    }
    window.count += amount;
  }

  private prune(now: number): void {
    for (const [key, window] of this.windows) {
      if (now - window.startedAt >= this.windowMs) this.windows.delete(key);
    }
    // Still full of live windows: drop the oldest so memory stays bounded.
    while (this.windows.size >= this.maxKeys) {
      const oldest = this.windows.keys().next().value;
      if (oldest === undefined) break;
      this.windows.delete(oldest);
    }
  }
}
