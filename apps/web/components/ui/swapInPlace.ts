import { flushSync } from "react-dom";

type SwapTransition = { ready?: Promise<unknown>; finished?: Promise<unknown> };
type SwapDocument = Document & { startViewTransition?: (update: () => void) => SwapTransition };

/**
 * Makes a change that swaps text across the page, such as the app language
 * or the reading language, as one short crossfade on the spot: the old page
 * fades out while the new one fades in, so nothing jumps. It uses the
 * browser's view transitions (Safari 18 and later, Chrome 111 and later);
 * without them the change happens at once. Nothing travels, so reduced
 * motion keeps the same crossfade.
 */
export function swapInPlace(change: () => void): void {
  const doc = typeof document === "undefined" ? undefined : (document as SwapDocument);
  if (typeof doc?.startViewTransition !== "function") {
    change();
    return;
  }
  try {
    const transition = doc.startViewTransition(() => flushSync(change));
    // A transition that another one replaces, or one started while the page
    // is hidden, is skipped. The change itself still happens.
    transition?.ready?.catch(() => undefined);
    transition?.finished?.catch(() => undefined);
  } catch {
    change();
  }
}
