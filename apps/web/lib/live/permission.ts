// Whether this site may use the microphone, known before asking for it. The
// Listen screen uses it to say what a tap on Start will do, and to explain
// a blocked microphone before anyone taps. Safari 16, Chrome 64 and
// Firefox 132 answer for "microphone"; elsewhere the answer is "unknown",
// and the first start finds out (error "permission_denied").
//
// iPhone Safari asks again after the page reloads, and a web app on the Home
// Screen can ask again after the screen was locked (WebKit bug 280394). So
// "prompt" there is normal and is no reason to warn.

export type MicrophonePermission = "granted" | "denied" | "prompt" | "unknown";

type Status = {
  state: string;
  addEventListener(type: "change", listener: () => void): void;
  removeEventListener(type: "change", listener: () => void): void;
};

async function queryStatus(): Promise<Status | null> {
  if (typeof navigator === "undefined" || !navigator.permissions?.query) return null;
  try {
    return (await navigator.permissions.query({
      name: "microphone" as PermissionName,
    })) as unknown as Status;
  } catch {
    // The browser does not know the "microphone" name.
    return null;
  }
}

function read(status: Status | null): MicrophonePermission {
  const state = status?.state;
  return state === "granted" || state === "denied" || state === "prompt" ? state : "unknown";
}

export async function microphonePermission(): Promise<MicrophonePermission> {
  return read(await queryStatus());
}

// Calls `listener` with the answer, then again whenever it changes, for
// example after the person allows the microphone in the site settings.
// Returns a function that stops watching.
export function watchMicrophonePermission(
  listener: (permission: MicrophonePermission) => void,
): () => void {
  let stopped = false;
  let status: Status | null = null;
  const onChange = () => {
    if (!stopped) listener(read(status));
  };
  void queryStatus().then((found) => {
    if (stopped) return;
    status = found;
    listener(read(found));
    found?.addEventListener("change", onChange);
  });
  return () => {
    stopped = true;
    status?.removeEventListener("change", onChange);
  };
}
