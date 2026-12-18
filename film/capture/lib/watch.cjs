// A read-only observer placed in the page before it loads. It reports when
// caption lines, their English, status changes, passport counts and flying
// heritage words appear, with the wall clock time, so the film can be cut to
// them. It changes nothing on the page.
function watcher() {
  if (window.__rawiWatch) return;
  window.__rawiWatch = true;
  const send = (type, data) => {
    try {
      window.__rawiCapture(JSON.stringify(Object.assign({ wall: Date.now(), type }, data)));
    } catch (error) {
      // The binding is not there yet on the very first tick.
    }
  };
  const start = () => {
    const pending = new Set();
    const describe = (p) => {
      const holder = p.closest("[data-listen-line], [data-line], [data-seq]");
      return {
        line: holder ? holder.getAttribute("data-listen-line") || holder.getAttribute("data-line") || holder.getAttribute("data-seq") : null,
        text: p.innerText.trim(),
        words: [...p.children]
          .filter((w) => w.textContent.trim())
          .map((w) => ({
            text: w.textContent,
            term: (w.dataset && w.dataset.termId) || null,
            delay: (w.style && w.style.getPropertyValue("--word-delay")) || null,
            fresh: /fresh/i.test(w.className),
          })),
      };
    };
    const flush = () => {
      for (const p of pending) {
        if (p.isConnected && p.innerText.trim()) send("line", describe(p));
      }
      pending.clear();
    };
    const note = (p) => {
      if (pending.size === 0) queueMicrotask(flush);
      pending.add(p);
    };
    const visit = (node) => {
      if (!(node instanceof Element)) return;
      if (node.parentElement === document.body && /ghost/i.test(String(node.className))) send("fly_start", { text: node.textContent });
      if (/stamp/i.test(String(node.className))) send("stamp", { text: node.textContent.trim().slice(0, 60) });
      const inside = node.closest('p[lang="ar"]');
      if (inside) note(inside);
      for (const p of node.matches('p[lang="ar"]') ? [node] : node.querySelectorAll('p[lang="ar"]')) note(p);
    };
    new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "childList") {
          record.addedNodes.forEach(visit);
          record.removedNodes.forEach((n) => {
            if (n instanceof Element && record.target === document.body && /ghost/i.test(String(n.className))) send("fly_end", { text: n.textContent });
          });
        } else if (record.type === "attributes") {
          const el = record.target;
          const name = record.attributeName;
          const value = el.getAttribute(name);
          if (name === "data-english") {
            const en = el.querySelector('p[lang="en"], [lang="en"]');
            send("english", { line: el.getAttribute("data-listen-line"), state: value, text: value === "ready" && en ? en.innerText.trim() : null });
          } else if (name === "data-activity" || name === "data-state") {
            send("status", { testid: el.dataset.testid || null, attribute: name, value, text: el.dataset.testid === "listen-status" ? el.innerText.trim() : null });
          } else if (name === "data-count") {
            send("count", { testid: el.dataset.testid || null, value });
          } else if (name === "aria-current" && el.hasAttribute("data-line")) {
            send("active_line", { line: el.getAttribute("data-line"), current: value });
          } else if (name === "data-step") {
            send("step", { value });
          }
        }
      }
    }).observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-english", "data-activity", "data-state", "data-count", "aria-current", "data-step"],
    });
  };
  // When a saved sound starts, stops and how far it has played, so the film
  // can lay the same sound file under the pictures at the right time.
  for (const what of ["play", "playing", "pause", "ended", "waiting", "timeupdate"]) {
    document.addEventListener(
      what,
      (event) => {
        const media = event.target;
        if (!(media instanceof HTMLMediaElement)) return;
        const file = String(media.currentSrc || "").split("/").pop().split("?")[0];
        send("sound", { what: what === "timeupdate" ? "position" : what, at: Math.round(media.currentTime * 1000) / 1000, file });
      },
      true,
    );
  }
  if (document.documentElement) start();
  else document.addEventListener("DOMContentLoaded", start, { once: true });
}
module.exports = { watcher };
