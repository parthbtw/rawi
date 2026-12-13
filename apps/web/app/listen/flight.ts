// A heritage word heard for the first time flies from the caption to the
// passport icon (brief Part 4, item 4). A copy of the word travels on top
// of the page with transform and opacity only; the caption itself never
// moves. With reduced motion there is no flight: the counter just changes.

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

// Resolves when the copy has landed (or at once when nothing can fly).
export function flyToPassport(
  word: HTMLElement,
  target: HTMLElement,
  options: { durationMs: number; easing: string; className: string },
): Promise<void> {
  if (prefersReducedMotion() || typeof word.animate !== "function") return Promise.resolve();
  const from = word.getBoundingClientRect();
  const to = target.getBoundingClientRect();
  if (from.width === 0 || to.width === 0) return Promise.resolve();

  const copy = document.createElement("span");
  copy.textContent = word.textContent;
  copy.className = options.className;
  copy.setAttribute("aria-hidden", "true");
  copy.lang = "ar";
  copy.dir = "rtl";
  copy.style.left = `${from.left}px`;
  copy.style.top = `${from.top}px`;
  copy.style.width = `${from.width}px`;
  copy.style.height = `${from.height}px`;
  document.body.appendChild(copy);

  const dx = to.left + to.width / 2 - (from.left + from.width / 2);
  const dy = to.top + to.height / 2 - (from.top + from.height / 2);
  const animation = copy.animate(
    [
      { transform: "translate(0, 0) scale(1)", opacity: 1 },
      { transform: `translate(${dx * 0.5}px, ${dy * 0.35}px) scale(0.8)`, opacity: 1, offset: 0.55 },
      { transform: `translate(${dx}px, ${dy}px) scale(0.25)`, opacity: 0 },
    ],
    { duration: options.durationMs, easing: options.easing, fill: "forwards" },
  );
  return new Promise((resolve) => {
    const done = () => {
      copy.remove();
      resolve();
    };
    animation.onfinish = done;
    animation.oncancel = done;
  });
}
