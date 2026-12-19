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
// A second read-only observer, for the Majlis windows (host, reader phones
// and the big screen). It reports when a caption line is first in the page,
// when the line under it (the translation) first shows or changes, what the
// page's header says (Live, the number of phones) and what its notes say,
// each with the wall clock time of the change. It changes nothing.
function majlisWatcher() {
  if (window.__rawiMajlisWatch) return;
  window.__rawiMajlisWatch = true;
  const send = (wall, type, data) => {
    try {
      window.__rawiCapture(JSON.stringify(Object.assign({ wall, type }, data)));
    } catch (error) {
      // The binding is not there yet on the very first tick.
    }
  };
  const seen = new Map();
  const nodes = new WeakMap();
  let made = 0;
  let header = null;
  let notes = null;
  let since = null;
  const check = () => {
    const wall = since ?? Date.now();
    since = null;
    let row = 0;
    for (const p of document.querySelectorAll('p[lang="ar"]')) {
      const arabic = p.textContent.trim();
      if (!arabic) continue;
      const holder = p.closest("[data-seq]");
      const seq = holder ? Number(holder.getAttribute("data-seq")) : null;
      // Where the page gives a line no number, each paragraph the page
      // makes is its own line. So the same words said again count as a new
      // line, also on the big screen, which keeps only its newest lines.
      let key = "seq:" + seq;
      if (seq === null) {
        let known = nodes.get(p);
        if (!known || known.arabic !== arabic) {
          known = { id: made, arabic };
          made += 1;
          nodes.set(p, known);
        }
        key = "node:" + known.id;
      }
      const next = p.nextElementSibling;
      const under = next && next.matches("p[lang]") && next.getAttribute("lang") !== "ar" ? next : null;
      const text = under ? under.textContent.trim() : "";
      const lang = under ? under.getAttribute("lang") : null;
      const state = !under ? "none" : /ready/i.test(String(under.className)) ? "ready" : text ? "failed" : "waiting";
      const before = seen.get(key);
      if (!before) send(wall, "room_line", { seq, row, arabic });
      if (under && (!before || before.text !== text || before.state !== state || before.lang !== lang)) {
        send(wall, "room_translation", { seq, row, arabic: seq === null ? arabic : undefined, lang, state, text: text || null });
      }
      seen.set(key, { text, state, lang });
      row += 1;
    }
    const head = document.querySelector("header");
    const said = head ? head.innerText.replace(/\s+/g, " ").trim() : null;
    if (said !== header) {
      header = said;
      send(wall, "room_header", { text: said });
    }
    const noted = [...document.querySelectorAll('[role="status"], [role="alert"], [role="alertdialog"]')]
      .map((note) => note.innerText.replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .join(" | ");
    if (noted !== notes) {
      notes = noted;
      send(wall, "room_notes", { text: noted });
    }
  };
  let timer = null;
  const start = () => {
    new MutationObserver(() => {
      if (since === null) since = Date.now();
      if (timer !== null) return;
      timer = setTimeout(() => {
        timer = null;
        check();
      }, 40);
    }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["class", "lang", "data-activity", "hidden"] });
    check();
  };
  if (document.documentElement) start();
  else document.addEventListener("DOMContentLoaded", start, { once: true });
}

module.exports = { watcher, majlisWatcher };
