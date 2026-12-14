// Shares the passport picture with the phone's share sheet, or saves it
// where a browser cannot share files.

export type ShareResult = "shared" | "saved" | "cancelled" | "failed";

type ShareOptions = {
  fileName: string;
  title: string;
  /** A sentence with the link, for apps that take text with the picture. */
  text: string;
};

export async function sharePicture(blob: Blob, options: ShareOptions): Promise<ShareResult> {
  const file = new File([blob], options.fileName, { type: blob.type || "image/png" });
  const data: ShareData = { files: [file], title: options.title, text: options.text };
  if (typeof navigator.share === "function" && navigator.canShare?.(data)) {
    try {
      await navigator.share(data);
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return "cancelled";
      }
      // Refused, for example when the press was too long ago: save instead.
    }
  }
  try {
    saveFile(blob, options.fileName);
    return "saved";
  } catch {
    return "failed";
  }
}

function saveFile(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
  // Give the browser time to start the download before letting go.
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
