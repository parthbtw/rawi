// Making, sharing and saving the answers file in the browser. Nothing here
// sends a file anywhere by itself: the phone's share sheet or a download
// does, after a tap.

/** A JSON file, written the same way every time. */
export function jsonFile(data: unknown, name: string): File {
  return new File([`${JSON.stringify(data, null, 2)}\n`], name, { type: "application/json" });
}

/** True when the phone's share sheet can take this file. */
export function canShareFile(file: File): boolean {
  try {
    return typeof navigator.share === "function" && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

export type ShareOutcome = "shared" | "cancelled" | "failed";

/** Opens the share sheet with the file. Call it straight from a tap. */
export async function shareFile(file: File, title: string): Promise<ShareOutcome> {
  try {
    await navigator.share({ files: [file], title });
    return "shared";
  } catch (error) {
    return error instanceof DOMException && error.name === "AbortError" ? "cancelled" : "failed";
  }
}

/** Saves the file through a download, to the phone's or the computer's files. */
export function saveFile(file: File): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** A random session id. Uses randomUUID where the page allows it. */
export function newSessionId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
