// Every screen the app links to, in one place. Home, the menu and the
// floating pill link to a screen only when it is ready, so nothing in the app
// leads to an unfinished page. When a thread finishes its screen, it flips
// `ready` here (or asks the app thread to).

export type ScreenId =
  | "welcome"
  | "home"
  | "clip"
  | "search"
  | "more"
  | "listen"
  | "majlis"
  | "majlisJoin"
  | "majlisStart"
  | "voiceCardNew"
  | "passport"
  | "results";

export type Screen = {
  href: string;
  ready: boolean;
};

export const SCREENS: Record<ScreenId, Screen> = {
  welcome: { href: "/", ready: true },
  home: { href: "/home", ready: true },
  clip: { href: "/clip", ready: true },
  search: { href: "/search", ready: true },
  more: { href: "/more", ready: true },
  // Built by other threads. Each flips to ready when its screen lands.
  listen: { href: "/listen", ready: true },
  // The Majlis page offers Join a Majlis first and Start a Majlis under it.
  majlis: { href: "/majlis", ready: true },
  majlisJoin: { href: "/majlis/join", ready: true },
  majlisStart: { href: "/majlis/new", ready: true },
  voiceCardNew: { href: "/card/new", ready: true },
  passport: { href: "/passport", ready: true },
  results: { href: "/results", ready: false },
};

/** The address of a screen, or null while it is not ready. */
export function hrefOf(id: ScreenId): string | null {
  const screen = SCREENS[id];
  return screen.ready ? screen.href : null;
}

/** The address of the first ready screen in the list. */
export function firstReady(...ids: ScreenId[]): string {
  for (const id of ids) {
    const href = hrefOf(id);
    if (href) return href;
  }
  return SCREENS.home.href;
}

export function storyHref(id: string): string {
  return `/story/${encodeURIComponent(id)}`;
}

export function wordHref(id: string): string {
  return `/word/${encodeURIComponent(id)}`;
}

/** A Voice card's own page, built by the Voice card thread. */
export function voiceCardHref(id: string): string {
  return `/card/${encodeURIComponent(id)}`;
}
