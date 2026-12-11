// Translations already paid for, kept in this server's memory. A replay of
// the same caption line, such as a built-in sample, costs nothing.

export class TranslationCache {
  private readonly entries = new Map<string, string>();

  constructor(
    private readonly maxEntries: number,
    seed: Record<string, string> = {},
  ) {
    for (const [text, english] of Object.entries(seed)) {
      this.entries.set(TranslationCache.key(text), english);
    }
  }

  static key(text: string): string {
    return text.trim().replace(/\s+/g, " ");
  }

  get(text: string): string | undefined {
    const key = TranslationCache.key(text);
    const value = this.entries.get(key);
    if (value !== undefined) {
      // Move to the end so the least recently used entry is dropped first.
      this.entries.delete(key);
      this.entries.set(key, value);
    }
    return value;
  }

  set(text: string, english: string): void {
    const key = TranslationCache.key(text);
    this.entries.delete(key);
    this.entries.set(key, english);
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }
}
