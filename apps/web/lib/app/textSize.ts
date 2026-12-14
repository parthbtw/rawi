// The caption size chosen on More, without any React, so the app layout (a
// server component) can put the boot script in the page.

export const TEXT_SIZE_KEY = "rawi.textSize";

export const TEXT_SIZES = ["normal", "large", "larger"] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

/** How much bigger captions get at each size. */
export const CAPTION_SCALE: Record<TextSize, number> = {
  normal: 1,
  large: 1.2,
  larger: 1.4,
};

/** Writes the text size onto <html>, where caption styles read it. */
export function applyTextSize(size: TextSize, root: HTMLElement = document.documentElement): void {
  root.dataset.textSize = size;
  root.style.setProperty("--caption-scale", String(CAPTION_SCALE[size]));
}

/**
 * Runs before first paint (see app/(app)/layout.tsx), so captions never jump
 * from one size to another while the page loads. It is written from
 * CAPTION_SCALE, so the two can never differ; anything else stored falls
 * back to the normal size.
 */
export const TEXT_SIZE_BOOT_SCRIPT = `(function(){try{var s=localStorage.getItem(${JSON.stringify(TEXT_SIZE_KEY)}),k=${JSON.stringify(CAPTION_SCALE)};if(!Object.prototype.hasOwnProperty.call(k,s))s="normal";var d=document.documentElement;d.setAttribute("data-text-size",s);d.style.setProperty("--caption-scale",String(k[s]))}catch(e){}})();`;
