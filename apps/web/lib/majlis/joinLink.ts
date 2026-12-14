// Where phones join a room. The QR code on the host page and the big
// screen holds the full address, so a phone's own camera opens the room.

export const JOIN_PATH = "/majlis/join";

const CODE = /^\d{6}$/;

export function isRoomCode(value: string): boolean {
  return CODE.test(value);
}

// The page that joins the room with this code.
export function joinPath(code: string): string {
  return `${JOIN_PATH}/${code}`;
}

// The full address for the QR code, such as
// https://rawi-captions.vercel.app/majlis/join/123456.
export function joinUrl(origin: string, code: string): string {
  return `${origin.replace(/\/+$/, "")}${joinPath(code)}`;
}

// The address as people type it, without https:// in front.
export function shortJoinAddress(origin: string): string {
  return `${origin.replace(/^https?:\/\//, "").replace(/\/+$/, "")}${JOIN_PATH}`;
}

// The big screen of a room, opened from the host page.
export function stagePath(roomId: string, lang?: string): string {
  const query = lang ? `?lang=${encodeURIComponent(lang)}` : "";
  return `/stage/${encodeURIComponent(roomId)}${query}`;
}

export function hostPath(roomId: string): string {
  return `/majlis/host/${encodeURIComponent(roomId)}`;
}
